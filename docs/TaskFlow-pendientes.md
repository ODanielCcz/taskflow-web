# TaskFlow · Pendientes para retomar en Codex Remote

**Corte del 26 de diciembre de 2026 (UTC)** · [ODanielCcz/taskflow-web](https://github.com/ODanielCcz/taskflow-web) · `main` · [`2319056`](https://github.com/ODanielCcz/taskflow-web/commit/231905673dc0445c90ca6314f2c9f270c45843c4)

> **El punto 5 queda en pausa para Codex Remote.** Corresponde al bloque J de diseño. El rediseño de las barras de desplazamiento queda registrado como **SC-01** y se puede encargar por separado. Este documento conserva el trabajo pendiente. Para ejecutar un bloque, elige su identificador y usa el mensaje del final.

[Prioridades](#prioridades) · [Pendientes técnicos](#tecnica) · [Punto 5](#diseno) · [Scroll](#scroll) · [Piloto privado](#piloto) · [Producto](#producto) · [Pruebas](#pruebas) · [Mensaje para Codex](#remote)

## 1. Estado actual

Daniel ya pudo entrar en la web local. La referencia de trabajo es **un solo monorepo** con Angular, API, Notificaciones e infraestructura. Los enlaces de código apuntan al commit revisado para que se pueda comparar con cambios posteriores. Al retomar, lee la rama actual antes de editar.

| Área | Qué ya funciona o se verificó | Qué queda abierto |
| --- | --- | --- |
| Acceso y tareas | Registro, sesión, creación de tareas, recarga, menús de prioridad y fecha, deshacer y navegación por teclado. | Pruebas en dispositivos reales y refinamiento visual. |
| Datos y colaboración | PostgreSQL, Flyway, consultas por cursor, permisos calculados en la API, edición versionada y actualización entre sesiones. | Repetir medidas con otras distribuciones de datos y comprobar sesiones prolongadas. |
| Operación | Se ensayaron actualización conjunta, reversión y restauración de las dos bases con datos de laboratorio. | Alojamiento, proveedor de correo, alertas, copias externas y piloto. |
| Entrega | [Los 15 commits](https://github.com/ODanielCcz/taskflow-web/compare/9faaeb9...2319056) llegaron a GitHub. [La ejecución de Actions](https://github.com/ODanielCcz/taskflow-web/actions/runs/51895730853) pasó las verificaciones. | La publicación de las imágenes y el despliegue al servidor se omitieron. |

**Referencia de pruebas de la entrega anterior.** Pasaron 348 pruebas de API, 107 de Notificaciones, 155 unitarias de Angular, 131 comprobaciones de capas, 8 de compilación y PWA, 83 escenarios de extremo a extremo y 2 de colaboración. En Windows también pasaron 14 pruebas de entorno y 112 de operación. Otras 20 de operación requieren Linux. Estos recuentos sirven para comparar el alcance de nuevas ejecuciones. Esta entrega documental no volvió a ejecutar la aplicación.

El [ensayo de carga](https://github.com/ODanielCcz/taskflow-web/actions/runs/51895730853/job/160448024972) registró 931 solicitudes, cero fallos y 10,42 ms en el percentil 95. Los datos eran sintéticos. La [restauración ensayada](https://github.com/ODanielCcz/taskflow-web/actions/runs/51895730853/job/160456180313) conservó los recibos sin repetir el correo ya aceptado en ese escenario.

## 2. Contexto importante

- En Windows la copia activa estaba en `D:\opt\Proyectos\taskflow-monorepo`. La sesión verificada usó `http://127.0.0.1:4300/login`, API en `8180`, Notificaciones en `8181` y Mailpit en `8125`. El proyecto de Compose se llama `tfnext`. Esa dirección pertenece al equipo de Daniel. En la nube usa el entorno de la tarea y datos ficticios.
- Una instalación nueva usa por defecto `4200`, `8080`, `8081` y `8025`, respectivamente. El arranque imprime las direcciones efectivas. Conserva la configuración privada, las cuentas y los volúmenes locales donde están.
- Para distinguir deuda vigente de notas antiguas, empieza por la [memoria del proyecto](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/TaskFlow.md), la [revisión integral actual](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/architecture/revision-integral.md) y la [guía de seguridad](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/seguridad-produccion.md). Los cinco casos del [informe histórico de fallos](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/fallos-confirmados.md) ya se corrigieron. Solo reabre un caso si se reproduce en la rama actual.
- **El punto 5 y la fase 5 son trabajos distintos.** El primero agrupa las mejoras de diseño. La [fase 5](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/fase-5.md) del repositorio describe la preparación de un piloto privado. Los identificadores J y SC corresponden a la interfaz. Los identificadores 5.2 a 5.6 pertenecen al piloto.

<a id="prioridades"></a>

## 3. Próximos pasos

| Orden sugerido | Trabajo | Cómo saber que terminó |
| --- | --- | --- |
| 1 · Desarrollo local | **DEV-01**. Evitar que una compilación afecte a la aplicación abierta. | Arranque, segunda compilación y operación real verificados en una instalación desechable. |
| 2 · Validación | **QA-01 a QA-04**. Probar navegación, PWA, cuentas y permisos. | Matriz de dispositivos, resultados reproducibles y límites de la prueba. |
| 3 · Datos y operación | **DAT-01, DAT-02 y SEG-01**. Medir consultas, entregas y controles de la versión candidata. | Mediciones comparables y decisiones justificadas. |
| Reservado para la nube | **Punto 5, J1 a J7**. Empezar por **SC-01** cuando Daniel lo retome. | Evidencia de antes y después, pruebas y pendientes de validación física. |
| Antes de admitir personas externas | **5.2 a 5.6**. Validar el entorno real por etapas. | Cada etapa tiene evidencia, responsable y criterio de salida. |
| Por decidir | **PRO-01 a PRO-04**. Definir si merece la pena ampliar los flujos. | Decisión explícita y escenarios de aceptación para cada ampliación elegida. |

Las casillas vacías indican trabajo por hacer o por comprobar. Los escenarios de validación describen qué probar y qué resultado esperar. Al cerrar una casilla, anota el commit, el entorno, la prueba ejecutada y el resultado. Si falta un recurso, deja identificada la parte que falta verificar.

<a id="tecnica"></a>

## 4. Pendientes técnicos y de verificación

### Entorno local

- [ ] **DEV-01 · Proteger los archivos que usa la aplicación en ejecución.** En la sesión anterior se reconstruyó un JAR que seguía leyendo la JVM. El endpoint de salud respondía `UP` y el registro fallaba al cargar clases. El acceso se recuperó al reiniciar los servicios con artefactos íntegros. Queda prevenir la repetición.
  - Revisar [el lanzador local](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/infrastructure/dev/run.mjs), [la compilación](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/infrastructure/dev/gradle.mjs) y [las pruebas del entorno](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/infrastructure/dev/environment.test.mjs). Comparar una copia del JAR por ejecución con una comprobación que impida sustituir el archivo en uso. Elegir la opción más sencilla que proteja ambos servicios.
  - Reproducir en un entorno desechable con puertos propios. Arrancar, comprobar el acceso, intentar otra compilación y verificar que el proceso conserva su artefacto o recibe un aviso antes de tocarlo. Probar registro, inicio de sesión, creación y lectura de una tarea tras recargar. Comprobar también que se puede reiniciar sin perder datos.
  - Mientras tanto, usar otra copia de trabajo para los ensayos que recompilan el backend o detener de forma ordenada la ejecución propia antes de recompilar. Documentar la opción elegida en la guía de desarrollo.

### Navegadores, accesibilidad y colaboración

- [ ] **QA-01 · Accesibilidad en equipos físicos.** Partir de las [108 situaciones medidas en el bloque H](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/mediciones-bloque-h.csv). Recorrer registro, inicio, paleta, tarea, menú, fecha, deshacer y cierre con teclado. Probar una combinación de escritorio con lector de pantalla y otra móvil, por ejemplo NVDA en Windows y VoiceOver o TalkBack en el teléfono. Registrar foco perdido, controles sin nombre, orden de lectura y avisos duplicados. Anotar las combinaciones que falten.
- [ ] **QA-02 · PWA instalada.** Probar la versión compilada, instalación, actualización con una pestaña antigua y reapertura sin red. Guardar un título ficticio, recargar y reconectar. Debe crearse una sola tarea. Repetir al cerrar sesión y cambiar de cuenta. La cuenta nueva nunca debe recibir el borrador anterior. Revisar qué información conserva el navegador según la [guía de PWA](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/PREFERENCIAS-PWA.md).
- [ ] **QA-03 · Sesiones y permisos simultáneos.** En dos perfiles de prueba, editar una tarea compartida, cambiar el rol desde la otra sesión y cortar y recuperar la conexión. Verificar que el editor respeta los permisos nuevos, una versión antigua no pisa cambios y los datos dejan de mostrarse al retirar el acceso. Añadir renovación simultánea en dos pestañas y cierre con peticiones en curso. Usar [el recorrido del bloque G](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/bloque-g.md).
- [ ] **QA-04 · Fechas y recordatorios.** Repetir con dos zonas horarias, cerca de medianoche y durante un cambio de horario donde corresponda. Probar hoy, mañana, recurrencia, movimiento en calendario y deshacer. Contrastar la fecha civil, los contadores, el recordatorio y la siguiente ocurrencia. Conservar zona y hora de prueba para poder reproducir diferencias.

### Rendimiento, entregas y seguridad

- [ ] **DAT-01 · Consultas con datos representativos.** Repetir el [ensayo de tablero](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/bloque-f.md) con 100 000 y un millón de tareas en laboratorio. Separar cuentas personales de cuentas con muchos proyectos compartidos. Incluir palabras cortas, muy comunes y raras, páginas profundas, historial y cambios de permisos. Comparar la misma versión de datos y el mismo equipo antes y después.
  - Guardar tiempos p50, p95 y p99, errores, cantidad de resultados, filas leídas y bloques consultados. Revisar planes con `EXPLAIN (ANALYZE, BUFFERS)` únicamente en la copia de ensayo, porque ejecuta la consulta. Comprobar visibilidad y orden estable entre páginas antes de aceptar una mejora de latencia.
  - Proponer un cambio de índice o consulta cuando el plan muestre un coste concreto. Medir también escrituras, tiempo de migración y tamaño. En reportes usar métricas agregadas y términos sintéticos.
- [ ] **DAT-02 · Entregas y recuperación.** Medir antigüedad del recibo pendiente más viejo, retraso respecto de la hora elegida, reintentos y resultados inciertos. Simular interrupción y recuperación de RabbitMQ y SMTP en laboratorio. Verificar permisos antes de entregar. Si se desconoce si SMTP aceptó el mensaje, reconciliar el recibo antes de decidir un reenvío. Guardar conteos y tiempos.
- [ ] **SEG-01 · Comprobación de la versión candidata.** Revisar dependencias directas y transitivas, imágenes base, permisos del flujo de GitHub y alertas aplicables al commit elegido. Documentar versiones y tratamiento de hallazgos. Verificar cookies de sesión, renovación, cierre, WSS, cabeceras, caché de la PWA y ausencia de datos privados en registros en el dominio de prueba. La revisión previa cubrió configuración y pruebas funcionales.
- [ ] **SEG-02 · Mejora opcional de la política de estilos.** La política CSP admite estilos en línea por la inserción de estilos de Angular. Evaluar si compensa usar un valor único por documento para autorizarlos. Aceptar el cambio solo tras comprobar el arranque, los componentes dinámicos, los menús, la actualización y los recursos sin conexión. Registrar la decisión aunque se mantenga la configuración actual.

<a id="diseno"></a>

## 5. Bloque J · Sistema de diseño y refinamiento visual

**En pausa. Daniel lo retomará en Codex Remote.** Se conserva el alcance completo para que la próxima sesión pueda trabajar por partes. Las medidas siguientes son propuestas iniciales, salvo cuando se indica que ya existen en la aplicación.

### Qué conservar del diseño y de los videos

TaskFlow usa Geist, fondos oscuros o claros y un acento menta. La referencia de los videos sirve para comparar alineación, proximidad, forma y movimiento. El primer video ya se aplicó a los submenús de Prioridad y Cambiar fecha. Este último ofrece Hoy, Mañana y En una semana. Del segundo queda llevar las guías a las pantallas reales.

| Observación | Aplicación a TaskFlow |
| --- | --- |
| En el segundo video, entre 1,1 y 2,33 s, los huecos verticales de 28, 22 y 31 px pasan a 16 px. | Usar 16 px entre grupos equivalentes. Dar más espacio al cambio de sección que a dos filas relacionadas. |
| A los 3,96 s se ajustan esquinas y color. | Distinguir fila, control y panel mediante radios y superficie. Mantener la misma función visual en ambos temas. |
| A los 5,56 s se alinean iconos y textos. | Conservar los 12 px de entrada y 12 px hasta el texto del lateral expandido, el ajuste compacto de 6 px y los 12 px de entrada y 11 px de separación en los menús. |
| A los 9,5 s aparece información al mover el puntero por un gráfico. | Dejar los valores esenciales escritos y accesibles con teclado y tacto. Mostrar detalles adicionales solo si hay datos reales. |

### Entregas pequeñas para la nube

- [ ] **J1 · Definir medidas compartidas.** Inventariar [estilos globales](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/styles.css), tamaños de texto, espaciado, radios, bordes, sombras, foco y estados. Probar una escala de 4, 8, 12, 16 y 24 px, radios de 6 a 8 px en filas y controles y 12 px en paneles. Documentar excepciones justificadas, como diálogos grandes. Usar nombres por función y valores por tema. Incluir aquí los colores de SC-01 si se trabaja en conjunto.
- [ ] **J2 · Revisar el diseño atómico.** Ampliar, cuando ayude, las vistas existentes [`/diseno`](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/design/presentation/pages/design-page.ts) y [`/diseno/hoy`](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/design/presentation/pages/today-page.ts). Comparar átomos como botón, icono y progreso, moléculas como campos y selector de fecha, y organismos como listas, cabecera y panel de detalle. Cubrir reposo, foco, puntero, pulsación, deshabilitado, carga, vacío y error según corresponda. Extraer solo patrones realmente compartidos.
- [ ] **J3 · Homogeneizar controles y superficies flotantes.** Revisar acceso, registro, recuperación, formularios de tarea, filtros, selector de fecha, paleta y diálogos. Alinear etiquetas, ayudas, bordes, iconos y mensajes de error. Mantener el foco visible y devolverlo al control que abrió cada superficie. Respetar las acciones táctiles de 44 px donde ya existen y los atajos. Incluir los estados de carga, avisos con Deshacer y errores sin pérdida del borrador.
- [ ] **J4 · Reorganizar Estadísticas.** Aplicar la propuesta detallada debajo. Verificar cero, uno y muchos elementos, ambas apariencias y una columna en móvil. Conservar las cifras exactas al desactivar las animaciones o usar un lector de pantalla.
- [ ] **J5 · Refinar el dashboard, el calendario y el tablero.** En Hoy, alinear título, fecha, acción principal y contadores. La tarea seleccionada, el panel de detalle y la fila enfocada deben distinguirse. En Calendario, separar hoy, fecha elegida, foco y días fuera del mes. En Tablero, revisar encabezados, contadores, columnas vacías, tarjetas largas y movimiento con teclado. Comprobar que la actualización en vivo y Deshacer conservan la posición del usuario.
- [ ] **J6 · Ajustar transiciones.** Revisar lateral, panel de detalle, submenús, diálogos, paleta, notificaciones y filas al completar. Probar transiciones cortas y coherentes con la acción. El movimiento debe poder interrumpirse al cerrar o volver a abrir. Con `prefers-reduced-motion: reduce` retirar desplazamientos decorativos y mantener la respuesta inmediata. Conservar el tiempo de interacción propio del submenú.
- [ ] **J7 · Prevenir regresiones visuales.** Guardar una referencia antes del primer cambio. Repetir capturas con datos, zona horaria, tema, tipografía, navegador y tamaño fijos. Comparar foco, texto largo, vacíos, errores, carga y contenido abundante. Asociar las diferencias a cambios concretos y conservar las pruebas de interacción. Actualizar las referencias después de revisar el resultado.

### Ejemplo de J4 · Estadísticas

Actualmente [TaskStats](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/organisms/task-stats.ts) presenta el progreso y las tres prioridades con barras similares de 7 px. En la captura de escritorio ambos títulos competían por atención y se podía leer «1 vencidas». El primer cambio útil es dar protagonismo al avance, separar la distribución y corregir el singular.

**Propuesta de contenido con datos ficticios**

```text
Avance                                    67 %
16 de 24 tareas completadas
[████████████████░░░░░░░░]
8 pendientes, de las cuales 1 está vencida

Distribución por prioridad                 24 tareas
Alta          6      25 %
Normal       14      58 %
Baja          4      17 %
```

Probar paneles con radio de 12 px y una separación de 16 px entre secciones, 24 px de espacio interior en escritorio y 18 px en móvil. Si se mantiene una barra por prioridad, darle menos peso visual que al progreso. Reutilizar el [progreso accesible](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/shared/ui/atoms/progress-bar.ts) y los [nombres de prioridad](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/priorities.ts).

- Las 16 completadas y las 8 pendientes suman 24. La tarea vencida **ya está entre las 8 pendientes**. La distribución 6 + 14 + 4 usa las 24 tareas. Los porcentajes del ejemplo están redondeados.
- Con total cero, mostrar un mensaje útil y evitar divisiones por cero. Con una sola tarea, probar «1 tarea completada», «1 pendiente» y «1 vencida» en los estados que correspondan.
- El servidor define el conjunto visible y los recuentos en [DashboardSql](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/infrastructure/adapter/output/persistence/DashboardSql.kt) y [Dashboard](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/task/application/Dashboard.kt). Consumir esos valores aunque la lista esté paginada. El resumen actual describe un instante. Una gráfica histórica requeriría otra fuente de datos.

<a id="scroll"></a>

## SC-01 · Rediseñar las barras de desplazamiento

**Pendiente visual solicitado por Daniel.** El objetivo es que la barra se integre en el panel y siga siendo fácil de encontrar y usar. Se puede resolver como primera entrega independiente al retomar el diseño. En esta entrega solo se deja la especificación.

### Aspecto que se busca

Una lista larga debe tener una guía discreta en el borde interior. En reposo se ve un deslizador gris, con extremos redondeados donde el navegador lo permita y fondo continuo con la superficie. Al apuntarlo aumenta el contraste. Durante el arrastre puede tomar el acento menta. El texto, los botones y el indicador de foco deben quedar libres. Una lista corta no necesita un carril permanente.

| Estado propuesto | Tema oscuro | Tema claro |
| --- | --- | --- |
| Carril | Transparente sobre `#101217` o `#191C24` | Transparente sobre `#F8FAFC` o `#FFFFFF` |
| Deslizador en reposo | `#777F8C` | `#64748B` |
| Puntero encima, si se admite | `#A1A1AA` | `#475569` |
| Arrastre, si se admite | `#7DE2B2` | `#00694F` |

Los valores salen de la paleta actual. El contraste calculado del deslizador en reposo contra los dos fondos oscuros es 4,64:1 y 4,22:1. Contra los fondos claros es 4,55:1 y 4,76:1. Usar **3:1 como objetivo de diseño** y verificar las superficies reales, incluidas capas y fondos superpuestos. [Referencia sobre contraste de controles](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).

### Dónde revisar y qué cuidar

Las rutas de esta tabla parten de `frontend/taskflow-web/src/`. Los enlaces llevan al archivo original.

| Superficie | Punto de entrada | Prueba concreta |
| --- | --- | --- |
| Página, lista de tareas y detalle | [layout.css](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/layout.css) y [desk.css](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/pages/desk.css) | `.frame main`, `.desk > .content` y `aside` ya usan barras finas. Con lista larga y detalle abierto, desplazar uno debe conservar la posición del otro. Revisar el cambio de comportamiento con altura de 420 px o menos. |
| Barra lateral | [navigation.css](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/navigation.css) y [layout.css](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/layout.css) | Con la navegación expandida y poco alto, llegar al último destino sin que la página se mueva a la vez. Volver a compactar y comprobar alineación. |
| Búsqueda, comandos y trabajo sin red | [commands.css](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/commands.css), [paleta](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/shared/ui/organisms/command-palette.ts) y [panel sin red](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/shared/ui/organisms/offline-panel.ts) | Probar muchos resultados. El resultado activo sigue visible al bajar con flechas. Al cerrar vuelve el foco y se conserva la posición previa. |
| Menús y submenús | [interactions.css](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/interactions.css), [menú de tarea](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/molecules/task-menu.html) y [directiva de puntero](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/shared/ui/atoms/submenu-aim.ts) | Abrir junto al borde inferior. Alcanzar la primera y última opción. Cruzar en diagonal al submenú, usar flechas y cerrar por niveles con Esc. |
| Fecha, formularios y diálogos | [date-picker.css](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/shared/ui/molecules/date-picker.css) y [modal-dialog.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/shared/ui/molecules/modal-dialog.ts) | Abrir el teclado virtual con el último campo enfocado. Alcanzar Guardar y Cerrar. Al cerrar se recuperan el foco y el desplazamiento de origen. |
| Tablero y calendario | [task-board.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/organisms/task-board.ts) y [task-calendar.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/organisms/task-calendar.ts) | Comprobar columnas, fechas y títulos largos. Si una región precisa movimiento horizontal, mantenerlo dentro de esa región y evitar que se desplace todo el documento. |
| Acceso y otras páginas | [Rutas](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/app.routes.ts) y [estilos globales](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/styles.css) | Recorrer `/login`, `/registro`, `/recuperar`, `/restablecer`, `/verificar`, `/cuenta`, `/proyectos`, `/etiquetas`, `/historial` y `/estadisticas`. Sin desplazamiento sobrante cuando todo cabe. Con altura reducida o errores visibles, permitir llegar al último control. |

### Cómo abordarlo en una rama de trabajo

1. **Reproducir y medir.** Comparar una lista corta con otra de varias páginas, abrir detalle y un diálogo. Identificar qué elemento desplaza cada zona comparando `scrollHeight` con `clientHeight` y `scrollWidth` con `clientWidth`. Si caben todos los elementos y sobran unos píxeles, revisar alto del encabezado, márgenes, relleno, bordes y tamaño mínimo de hijos de flex o grid.
2. **Asignar una zona de desplazamiento por contenido.** En escritorio, lista y detalle pueden tener recorridos independientes. En móvil, respetar el flujo de la página y el comportamiento del panel superpuesto. Mantener accesibles los extremos. Evitar recortar contenido mediante un bloqueo global permanente de `body`.
3. **Centralizar la apariencia.** Declarar colores por tema en los estilos compartidos y aplicar una misma regla a las superficies que lo necesitan, incluidos los paneles flotantes. Conservar el desplazamiento nativo. Usar [scrollbar-color](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/scrollbar-color) y valorar [scrollbar-width](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/scrollbar-width) según el dispositivo. Probar ancho fino en escritorio y mantener el del sistema cuando facilite el uso. Evitar ocultar la barra o sustituirla por una implementación JavaScript.
4. **Evitar saltos.** Comparar el ancho del texto al filtrar de muchas tareas a una y volver. Probar [scrollbar-gutter](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/scrollbar-gutter) con `stable` solo donde aparezca un salto medible. Verificar también equipos con barras superpuestas. En colores forzados dejar al sistema controlar el color y el tamaño.
5. **Comprobar interacción.** Probar rueda, panel táctil, arrastre, Tab, flechas, Inicio, Fin y avance de página según el control. En un diálogo abierto el fondo conserva su posición. Al cerrarlo debe volver a responder. Respetar los ajustes de movimiento reducido y de barras visibles del sistema.

### Criterios para cerrar SC-01

- [ ] La barra se distingue sobre cada superficie en claro y oscuro. Sigue siendo utilizable si el navegador aplica su aspecto nativo.
- [ ] Con contenido corto se elimina el desplazamiento sin función. Con contenido largo se llega al último elemento. No aparecen dos barras que muevan el mismo contenido ni desplazamiento horizontal de página accidental.
- [ ] En **320 × 568** las acciones del menú de tarea siguen cabiendo con controles de al menos 44 px. En **568 × 320** el panel puede desplazarse hasta ambos extremos. Se conservan las opciones táctiles en un solo panel y el margen de 140 ms para cruzar con el puntero.
- [ ] En **390 × 844**, **1200 × 810** y **1920 × 1080**, al abrir, filtrar, cambiar de tema, seleccionar, deshacer o cerrar, el contenido conserva la posición esperada y el foco queda visible.
- [ ] Repetir con zoom del 200 %, colores forzados, teclado virtual y movimiento reducido. Comprobar en Edge o Chrome sobre Windows, Firefox y un teléfono real. Señalar por separado las pruebas realizadas mediante emulación.
- [ ] Adjuntar capturas comparables antes y después y una prueba de interacción que reproduzca el problema corregido. Si el sistema oculta la barra en capturas, acompañar la evidencia con las medidas del contenedor y una grabación breve del desplazamiento.

<a id="piloto"></a>

## 6. Fase 5 del repositorio · Del laboratorio al piloto privado

El [bloque 5.1](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/fase-5-1.md) ya se ensayó en laboratorio. Los cinco pasos siguientes siguen propuestos. Pueden prepararse con esta lista sin contratar servicios, publicar imágenes, desplegar ni enviar correos externos. Para los ensayos reales hacen falta el destino elegido y acceso autorizado.

### 5.2 · Preproducción privada

- [ ] Elegir alojamiento, región, recursos, dominio de prueba y responsables de acceso. Separar datos, identidades y secretos del resto de entornos. Restringir el acceso al servidor, Docker, las bases y RabbitMQ.
- [ ] Configurar DNS, cadena de confianza HTTPS, renovación y WSS en `/api/live`. Comprobar la renovación antes de activar HSTS. Revisar las [conexiones de RabbitMQ](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/seguridad-rabbitmq.md) y el acceso a telemetría.
- [ ] Elegir un commit que haya pasado CI. Registrar las tres imágenes inmutables de web, API y Notificaciones por digest, el acceso al registro y las aprobaciones del entorno de GitHub. Disponer de una versión anterior compatible.
- [ ] Si el destino necesita V19, ensayar la migración con volumen representativo y una copia restaurable de ambas bases. Medir cuánto tiempo quedan bloqueadas las escrituras al crear el índice. Acordar la ventana de mantenimiento. Seguir [despliegue y reversión](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/despliegue-reversion.md#antes-de-actualizar-a-v19) si el esquema deja de ser compatible con la versión anterior.

La aplicación actual maneja la sesión web desde el mismo origen. Si se decide separar el dominio de la API, validar de nuevo las cookies, los orígenes admitidos, la renovación, los controles de contexto y la conexión en vivo antes de habilitarlo.

**Salida.** Desde el dominio de prueba se puede iniciar sesión, crear una tarea, recibir su cambio en otra sesión, renovar y cerrar. Se registraron los tiempos de la actualización y la recuperación y se identificó la versión que se puede restaurar.

### 5.3 · Correo externo

- [ ] Elegir proveedor, remitente y buzones de prueba autorizados. Validar TLS y los registros de dominio indicados por el proveedor. Definir quién recibe rechazos y rebotes.
- [ ] Con autorización de envío, comprobar verificación de cuenta, recuperación de acceso y recordatorio. Comparar aceptación por el proveedor, llegada al buzón y carpeta de correo no deseado. Comprobar que cancelar un aviso o perder permisos impide una entrega que ya no corresponda.
- [ ] Documentar límites, rechazos temporales, rebotes y conciliación de respuestas inciertas con la [guía del proveedor](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/proveedor-smtp.md) y la [operación de notificaciones](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/notificaciones-smtp.md).

**Salida.** Hay evidencia de recepción para cada flujo habilitado y un responsable sabe qué hacer cuando la entrega queda incierta. Mailpit sigue siendo el buzón del laboratorio.

### 5.4 · Medición externa y alertas

- [ ] Situar la [sonda HTTPS](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/sonda-https.md) fuera del servidor y medir desde otra red. Diferenciar caída del servicio, ausencia de mediciones y retraso de correo. Incluir actualizaciones y ventanas sin servicio.
- [ ] Acordar objetivos y umbrales sobre disponibilidad, latencia, cola, retraso de recordatorios, caducidad de certificados y antigüedad de la última copia válida. El [99,9 % del laboratorio](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/objetivos-servicio.md) es una referencia para discutir.
- [ ] Asignar responsable, canal y escalamiento. Ensayar un fallo controlado en preproducción y comprobar que llegan aviso y recuperación. Definir permisos y retención de métricas, trazas y registros. Consultar [alertas](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/metricas-alertas.md) y [telemetría](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/telemetria.md).

**Salida.** Una interrupción controlada produce un aviso recibido y atendido. Hay horas de detección, respuesta y recuperación, junto con un procedimiento para repetir el ejercicio.

### 5.5 · Copias y recuperación fuera del servidor

- [ ] Acordar cuánto tiempo puede tardar la recuperación (**RTO**) y cuántos datos se admite perder expresados en tiempo (**RPO**). Definir frecuencia, cifrado, ubicación externa, custodia de claves, permisos, conservación y responsable.
- [ ] Seguir el [procedimiento de copias](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/copias-recuperacion.md). La copia coordinada cubre PostgreSQL de API y Notificaciones. Las definiciones de RabbitMQ recrean colas vacías. Comprobar antes que ambas colas, incluida la de errores, estén vacías y conciliar envíos en curso. Si quedan mensajes, aplazar la copia y resolver la causa sin purgar las colas.
- [ ] Restaurar la pareja compatible en otro servidor aislado. Verificar usuario, tareas, proyectos compartidos, historial, permisos, recibos, recuperación del canal de eventos y ausencia de reenvíos indebidos. Medir tiempo completo y punto de datos recuperado.

**Salida.** Otra persona puede seguir la guía, recuperar el servicio con las imágenes previstas y comparar los resultados con RTO y RPO. Si se superan, ajustar el procedimiento y repetir.

### 5.6 · Piloto privado

- [ ] Definir grupo, duración, recorridos habituales, dispositivos, tratamiento de datos, soporte y responsable de detener el piloto. Acordar umbrales antes de invitar a nadie.
- [ ] Medir el uso habitual y una actualización con sesiones abiertas. Incluir un borrador, una pestaña antigua, una tarea compartida, avisos y reconexión. Registrar latencias, errores, interrupción percibida y comentarios de uso.
- [ ] Acordar causas de pausa, por ejemplo pérdida de datos, exposición entre cuentas, recuperación fallida o avisos repetidos. Revisar resultados y decidir si se amplía, se corrige o se revierte.

**Salida.** Queda una decisión documentada con versión, fecha, evidencia, incidencias pendientes y responsable. El modelo de despliegue previsto en un solo servidor requiere contemplar el tiempo de mantenimiento.

<a id="producto"></a>

## 7. Decisiones de producto y material de aprendizaje

Estas ampliaciones figuran en la [memoria de TaskFlow](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/TaskFlow.md). Mantener el comportamiento vigente hasta que se elija ampliar cada flujo.

| ID | Comportamiento actual | Pregunta y ejemplo de aceptación si se amplía |
| --- | --- | --- |
| PRO-01 · Invitaciones externas | La invitación aparece dentro de TaskFlow tras verificar el correo y caduca a los 14 días. | ¿Invitar por correo a personas sin cuenta? Definir vencimiento, revocación y destinatario. Un enlace revocado debe quedar inutilizable. |
| PRO-02 · Avisos del sistema | Hay campana interna y correo según preferencias y verificación. | ¿Usar notificaciones del navegador o dispositivo? Definir consentimiento, contenido en pantalla bloqueada y baja por dispositivo. Al cerrar sesión, el dispositivo compartido debe dejar de mostrar avisos de esa cuenta. |
| PRO-03 · Varios recordatorios | Cada persona dispone de un aviso por tarea pendiente. | ¿Permitir varios horarios? Definir límites, zona, recurrencia y deduplicación. Al mover o completar una tarea, comprobar qué ocurre con cada aviso. |
| PRO-04 · Edición sin red | Se puede capturar el título de una tarea personal. El borrador permanece en texto claro en el dispositivo hasta sincronizarlo o descartarlo. | ¿Extenderlo a ediciones y proyectos? Definir privacidad, conflicto de versiones, pérdida de permisos y cambio de cuenta. Una edición antigua debe poder revisarse sin sobrescribir cambios ajenos. |

- [ ] **DOC-01 · Actualizar el material del curso cuando se retome.** Alinear los ejemplos antiguos con el monorepo, Spring JDBC, los dos servicios y el cliente Angular. Conservar el recorrido de cada módulo, el árbol de carpetas por capa, el primer intento, la prueba que motiva el cambio y la versión refactorizada con paquetes e imports. Distinguir el ejemplo histórico de la implementación vigente. Es una propuesta editorial independiente del piloto.

## 8. Arquitectura que se debe conservar

| Parte | Responsabilidad y guía |
| --- | --- |
| Angular 22, TypeScript y Tailwind | Organizar por funcionalidad y mantener el diseño atómico. Los controles presentan datos y emiten intenciones. Las páginas componen la vista y el estado coordina los cambios asíncronos. Ver [arquitectura web](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/ARQUITECTURA.md). |
| API Spring Boot con Kotlin | El dominio mantiene invariantes. La aplicación coordina casos de uso, transacciones y puertos. Los adaptadores HTTP y de Spring JDBC traducen los contratos. Las reglas de permisos se calculan en Kotlin. Mantener [las capacidades y proyecciones generadas con MapStruct](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/decisions/001-capacidades-y-adaptadores.md) cuando haga falta un mapeo. |
| PostgreSQL y Flyway | Cada servicio posee su base y sus migraciones. En el entorno local revisado, la API alcanzó V19 y Notificaciones V4. Consultar el estado de cada destino antes de actualizar. Conservar intactas las migraciones ya aplicadas. |
| Eventos y correo | La API publica cambios en RabbitMQ. Notificaciones comprueba la autorización vigente con la API antes de intentar entregar. Revisar [la separación de servicios](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/fase-3.md) antes de cambiar contratos, reintentos o recibos. |

**Ejemplo de recorrido.** Al elegir «Mañana» en [el menú](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/molecules/task-menu.ts), [la página del escritorio](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/presentation/pages/desk.ts) coordina la acción y el foco. Consulta [DeskFacade](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/state/desk-facade.ts), [TaskStore](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/state/task-store.ts), [el contrato de tareas](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/application/tasks.ts) y [el adaptador HTTP](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/features/tasks/infrastructure/http-tasks.ts). La API valida la operación y la versión. Para mejorar la barra del menú basta con revisar la presentación y sus pruebas. Mantener las reglas de fechas y permisos en sus capas.

## 9. Archivos clave

- [README](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/README.md) y [scripts de la raíz](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/package.json) reúnen los requisitos, puertos, arranque y pruebas del monorepo. El [paquete web](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/package.json) identifica las comprobaciones incluidas en `check:web`.
- [Rutas de Angular](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/app.routes.ts) y [destinos del escritorio](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/src/app/core/navigation.ts) delimitan las páginas reales. Las vistas de muestra sirven para aislar componentes. Completar la comprobación en las rutas autenticadas.
- [Bloque H](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/bloque-h.md) y [bloque I](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/bloque-i.md) explican accesibilidad y permisos. Para los cambios de diseño, la tabla de SC-01 indica dónde reside cada estilo.
- [Seguridad para producción](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/seguridad-produccion.md), [actualización conjunta](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/fase-5-1.md) y [recuperación de datos](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/operations/copias-recuperacion.md) reúnen las condiciones de salida del laboratorio.

## 10. Archivos modificados

Esta entrega contiene únicamente **TaskFlow-pendientes.md**. El último cambio de aplicación que sirve de referencia es [`2319056`](https://github.com/ODanielCcz/taskflow-web/commit/231905673dc0445c90ca6314f2c9f270c45843c4). Actualizó el menú de tareas, la página del escritorio, la directiva para cruzar al submenú, los estilos de interacción y cuatro archivos de pruebas. El bloque J y SC-01 siguen sin implementar.

## 11. Decisiones tomadas

- Mantener la identidad visual elegida, las dos apariencias, la paleta de comandos, los contadores, el selector de fecha y Deshacer. Comparar cada cambio con el diseño anterior.
- Conservar el comportamiento ya verificado. Por ejemplo, cambiar la prioridad a Alta, mover la fecha a Mañana y deshacer el movimiento debe recuperar la fecha previa y mantener la prioridad Alta.
- Separar los cambios visuales de cualquier migración, publicación o ajuste de permisos. Guardar como evidencia capturas con datos ficticios, resultados de pruebas y limitaciones del entorno.

## 12. Supuestos de planificación

Los identificadores DEV, QA, DAT, SEG, J, SC, PRO y DOC sirven para repartir este trabajo. El orden sugerido se puede modificar. Los números 5.1 a 5.6 proceden del plan del repositorio. El orden visual, las medidas propuestas, las combinaciones de dispositivos y el ejemplo de 24 tareas se pueden ajustar al validar la experiencia.

## 13. Precauciones al retomar

- Si la rama avanzó, revisar primero los cambios posteriores al corte. Evitar restaurar archivos antiguos encima de mejoras recientes.
- Una respuesta de salud satisfactoria solo cubre esa petición. Confirmar una operación real de usuario tras reiniciar o actualizar.
- El diseño de Estadísticas y los ajustes de scroll están descritos dentro de este archivo para que la nube pueda trabajar sin las capturas, videos ni rutas privadas del equipo de Daniel.
- Mantener fuera de Git y de las evidencias las credenciales, archivos de entorno, cookies, cabeceras de sesión, volcados y datos personales. Usar cuentas y tareas ficticias. Para un trabajo visual basta una base de pruebas aislada.

<a id="pruebas"></a>

## 14. Cómo comprobar el siguiente cambio

### Preparar el entorno adecuado

Desde la raíz del monorepo, comprobar primero la rama y el estado de la copia. La referencia de este documento es `231905673dc0445c90ca6314f2c9f270c45843c4`. Si el clon incluye ese commit, comparar los cambios con la tercera orden. En un clon superficial se pueden ejecutar las dos primeras y registrar la versión disponible.

```powershell
git status --short --branch
git log -1 --oneline
git diff --stat 2319056 HEAD
```

En un clon nuevo se necesitan Node.js 24 y npm para el cliente. Para el conjunto completo se requieren además JDK 21, Docker con Compose v2 y Chrome o Chromium. Si el entorno usa Chromium, consultar `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` en el README. Ejecutar `setup` al preparar el clon o al cambiar el archivo de bloqueo del frontend.

**PowerShell en Windows, desde la raíz de una copia de trabajo**

```powershell
npm.cmd run setup
npm.cmd run check:web
```

**Codex Remote en Linux, desde la raíz de una copia de trabajo**

```bash
npm run setup
npm run check:web
```

`check:web` incluye análisis del código y tipos de las pruebas de navegador, reglas de capas, pruebas unitarias, compilación y comprobaciones de rutas y PWA. Para inspeccionar solo los componentes de muestra se puede arrancar Angular desde la raíz con `npm --prefix frontend/taskflow-web start` y visitar `/diseno` y `/diseno/hoy` en la dirección indicada. Las pantallas con cuenta requieren la API y una sesión de prueba.

### Arranque e integración

En **una instalación de desarrollo independiente**, una vez preparada, `npm.cmd start` en Windows o `npm start` en Linux compila los servicios y levanta el entorno. Esperar a que la consola muestre las direcciones. Usar Ctrl+C en esa terminal para detener Angular y las JVM. Si se desea detener también los contenedores de esa copia conservando sus volúmenes, utilizar `npm.cmd stop` o `npm stop`.

Elegir solo los comandos que correspondan al alcance, con la aplicación que se va a recompilar detenida o en una copia aislada. En Linux sustituir `npm.cmd` por `npm`.

| Cuándo | Comando PowerShell desde la raíz |
| --- | --- |
| Se modifica el lanzador local | `npm.cmd run check:dev` |
| Se modifican scripts de operación o configuración | `npm.cmd run check:ops` |
| Se toca un servicio de Kotlin | `npm.cmd run check:api` o `npm.cmd run check:notifications` |
| Se cambia una interacción de la web con datos reales de prueba | `npm.cmd run test:e2e` |
| Se cambia colaboración o entrega de eventos | `npm.cmd run test:live` o `npm.cmd run test:recovery` según el flujo |
| Se comparan consultas de tablero en laboratorio | `npm.cmd run test:dashboard-load -- 100000 --upgrade` y después `npm.cmd run test:dashboard-load -- 1000000 --upgrade` |
| Se miden entregas con datos sintéticos | `npm.cmd run test:delivery-load -- 5000` |
| Se necesita la comprobación general de ambos servicios, web, integración y recuperación | `npm.cmd test` |

Los ensayos de actualización y restauración corresponden a un **laboratorio Linux aislado** con Docker local, PowerShell 7 y los requisitos de [la fase 5.1](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/docs/fase-5-1.md). Ejecutarlos de uno en uno cuando se trabaje en la entrega de una versión.

```bash
npm run test:release -- --browser
npm run test:restore
```

Si en la nube falta Docker, un navegador o el acceso a dependencias, ejecutar las comprobaciones disponibles y describir exactamente cuáles quedaron pendientes. Una compilación satisfactoria deja por verificar el comportamiento de las pantallas.

### Regresión específica de J y SC-01

| Qué repetir | Pruebas existentes para consultar o ampliar |
| --- | --- |
| Alturas reducidas, ancho del documento, acceso al último control y estados adaptables | [viewport.spec.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/e2e/viewport.spec.ts) y [h-tasks.spec.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/e2e/h-tasks.spec.ts) |
| Menú cerca de los bordes, cruce diagonal, fecha, prioridad, deshacer y persistencia | [menus.spec.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/e2e/menus.spec.ts) y [scheduling-real.spec.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/e2e/scheduling-real.spec.ts) |
| Foco, lectura y recorrido por teclado | [accessibility.spec.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/e2e/accessibility.spec.ts) y [keyboard-navigation.spec.ts](https://github.com/ODanielCcz/taskflow-web/blob/231905673dc0445c90ca6314f2c9f270c45843c4/frontend/taskflow-web/e2e/keyboard-navigation.spec.ts) |

**Recorrido manual mínimo.** Abrir Hoy con suficientes tareas para usar la rueda. Bajar hasta una tarea próxima al final, abrir el detalle, recorrerlo y cerrarlo. Comprobar que la fila sigue a la vista. Abrir su menú, cambiar prioridad, cambiar fecha y deshacer. Abrir la paleta con Ctrl+K, ir al último resultado y salir con Esc. Repetir tras filtrar a una sola tarea, con ambos temas y en una ventana de poca altura. Registrar qué panel se desplazó en cada paso.

**Formato útil para cerrar cada pendiente**

| ID | Commit y entorno | Reproducción y resultado | Evidencia | Falta comprobar |
| --- | --- | --- | --- | --- |
| SC-01 · Ejemplo de registro | Indicar navegador, tema, zoom y dimensiones | Anotar si se alcanzó la última acción y si el fondo conservó su posición | Vincular capturas y resultado de pruebas | Identificar los dispositivos aún sin probar |

<a id="remote"></a>

## 15. Mensaje para copiar en Codex Remote

**Usar cuando Daniel decida retomar el punto 5.** Abrir el repositorio `ODanielCcz/taskflow-web` en Codex Remote y adjuntar este Markdown. El siguiente mensaje limita el primer cambio al scroll.

> Lee el Markdown adjunto de TaskFlow y comprueba qué cambió en mi rama desde `2319056`. Empieza únicamente por **SC-01**, el diseño y comportamiento de las barras de desplazamiento. Reproduce primero el problema en las pantallas reales y registra las medidas. Revisa también el acceso, el lateral, la lista y el detalle, la paleta, los menús, las fechas, los diálogos, el tablero y el calendario. Conserva el diseño atómico, la arquitectura hexagonal, la identidad menta y los dos temas. Usa estilos compartidos y el desplazamiento nativo. Corrige las barras duplicadas o sobrantes que puedas reproducir y conserva el acceso al contenido largo con teclado y tacto.
>
> Prueba el cambio con los tamaños y situaciones indicados en SC-01. Ejecuta las comprobaciones web y las de navegador disponibles. Entrégame el resumen por archivo, las capturas antes y después, las pruebas ejecutadas y cualquier validación pendiente. Deja el resto del bloque J para otra entrega. Mantén intactos los datos, los permisos y el despliegue.

Para retomar después el resto del bloque J, seleccionar el siguiente ID abierto, partir de las capturas ya aprobadas y actualizar las casillas de este documento junto con la evidencia de la nueva entrega.
