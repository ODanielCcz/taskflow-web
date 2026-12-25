# Bloque H · Accesibilidad y uso en móvil

El objetivo es que una persona pueda entrar, encontrar una tarea, cambiarla y volver a su punto de partida con teclado, lector de pantalla o tacto. El bloque mantiene la identidad de TaskFlow, los contratos HTTP, los permisos y los esquemas de datos.

## Qué cambió

| Recorrido | Comportamiento |
|---|---|
| Acceso y cuenta | Cada campo tiene nombre y ayuda. El primer error recibe el foco. Mostrar la contraseña, revocar una sesión o reintentar una petición conserva un punto de referencia. |
| Navegación | **Saltar al contenido** evita recorrer la cabecera y el menú en cada visita. Cada ruta tiene título propio. Al cambiar de página, el foco va al encabezado si se había perdido. Escribir en un filtro conserva el foco. |
| Paleta | **Ctrl + K** o **⌘ + K** abre el buscador. Las flechas seleccionan por identidad. Si llegan sugerencias antes de pulsar **Enter**, el mismo comando sigue marcado y visible mientras permanezca entre los resultados. Con la lista vacía se retira la opción activa y se anuncia cómo continuar. |
| Tareas | Tanto la fila como la tarjeta comunican estado, prioridad, vencimiento y permisos. En una ventana estrecha el detalle recibe el foco en su título y el editor en el campo de título. **Esc** devuelve el foco al control de origen. |
| Paginación | Si otra sesión modifica la lista al pulsar **Mostrar más**, se espera el resultado y se pide una sola página con el cursor actualizado. Cambiar el filtro cancela la petición pendiente. Si desaparece la página solicitada, el foco vuelve a la última tarea disponible o al encabezado de la vista vacía. |
| Edición concurrente | Un conflicto HTTP 409 conserva el borrador y deja un aviso junto a **Guardar**. El botón lo incluye en su descripción. Si se abrió otro borrador mientras llegaba la respuesta, el aviso identifica el guardado anterior. Un cambio de permisos sigue cerrando la edición cuando corresponde. |
| Tablero y calendario | El menú **Acciones** permite cambiar de prioridad. **Cambiar fecha** y **Deshacer cambio de fecha** permiten mover una tarea sin arrastrarla. Los dos calendarios comparten las mismas teclas. |
| Proyectos, etiquetas y personas | Cada grupo de iconos o colores tiene una parada de teclado. Las flechas recorren las opciones. Al cambiar permisos, archivar, renombrar o reintentar se conserva una referencia útil. |
| Avisos e historial | Se anuncia el resultado de descartar un aviso. Al ampliar el historial o la lista de tareas, la primera entrada añadida recibe el foco. |
| Sin red | Tanto el panel integrado como la página independiente asocian errores a los campos. El servicio de caché usa la versión `v3` de los recursos sin conexión. Los borradores pendientes mantienen su almacenamiento. |

## Medición reproducible

Comparamos la web de `ef7d2df` con este bloque en Chromium 156.0.8078.79 y axe-core 4.14.1. La revisión intermedia `532d341` solo cambió la configuración de pruebas de Spring y el diagnóstico de GitHub Actions. El [CSV por estado](mediciones-bloque-h.csv) conserva el resultado del recorrido de navegador con datos de prueba. La [prueba de regresión](../frontend/taskflow-web/e2e/accessibility.spec.ts) recorre las mismas 27 situaciones en cuatro combinaciones.

| Indicador | Antes | Con el bloque H |
|---|---:|---:|
| Estados con una o más infracciones automáticas de axe | 72 de 108 | 0 de 108 |
| Estados con algún control visible de ancho o alto menor que 24 px CSS | 46 de 108 | 0 de 108 |
| Contraste mínimo medido para el ejemplo de correo en tema claro | 3,51∶1 | 7,38∶1 |
| Contraste mínimo medido para el ejemplo de correo en tema oscuro | 4,86∶1 | 6,99∶1 |

Cada fila combina un estado, una ventana y un tema. Los tamaños en píxeles CSS fueron 320 × 568 y 1024 × 820 en claro, 390 × 844 y 1280 × 820 en oscuro. Las dos ventanas estrechas emulan entrada táctil. La ruta cubre cinco pantallas de acceso, dos de muestra, ocho estados de Hoy y doce vistas o diálogos adicionales. Incluye un título largo sin espacios. La integración continua usa movimiento reducido para estabilizar la captura.

Los recuentos indican en cuántos estados aparece un problema. Un componente compartido puede repetirse en muchas filas. Por ejemplo, la diferencia entre el nombre accesible y el texto visible aparecía en 72 estados. También se corrigieron saltos de encabezado, regiones mal situadas y una lista vacía que conservaba el rol de lista desplegada. El CSV anota las reglas por estado y usa 1 si se detectó algún control pequeño. Las dimensiones son una señal geométrica. La evaluación de WCAG considera también excepciones como el espaciado entre objetivos.

### Qué sigue requiriendo revisión

En la medición de cierre, axe dejó comprobaciones sin resolver en **73 estados**. La columna `revision_manual_despues` las distingue de las infracciones. Algunas filas incluyen varias reglas. El resultado puede variar al cambiar de motor, idioma o versión de los componentes.

| Regla | Comprobación complementaria |
|---|---|
| `color-contrast` | Hay fondos degradados, campos, iconos y elementos superpuestos. La [prueba de contraste](../frontend/taskflow-web/e2e/contrast.spec.ts) compone el fondo, el campo y el texto de ejemplo en un píxel de Canvas para ambos temas. Comprueba los extremos del degradado, el valor escrito, la ayuda, los enlaces, los errores y el borde. Queda revisar visualmente otras combinaciones de fondo, selección y estados. |
| `label-content-name-mismatch` | Los símbolos de cierre y cambio de mes se comprueban por su nombre de acción. Conviene repetir el recorrido con control por voz. |
| `aria-valid-attr-value` | El menú de Angular CDK crea su panel al abrirlo. Se prueba apertura, navegación, cierre y retorno de foco. |
| `aria-hidden-focus` | Los elementos auxiliares de `CdkTrapFocus` redirigen el recorrido. Se prueban **Tab** y **Mayús + Tab** en los extremos, el fondo inactivo y el paso de 941 a 940 px. |

Estas comprobaciones cubren escenarios concretos. Una evaluación completa de conformidad con [WCAG 2.2](https://www.w3.org/TR/WCAG22/) exige también revisión humana.

## Decisiones visuales

Tomamos como referencia la [jerarquía tipográfica de Fluent 2, de Microsoft](https://fluent2.microsoft.design/typography/). Conservamos Geist y la paleta del proyecto. Los valores propios se eligieron para mantener espacio de lectura en una lista densa, distinguir el foco y evitar que una acción invada otra.

| Elemento | Valor y unidad | Origen | Motivo |
|---|---|---|---|
| Título de la vista de tareas | 24 a 34 px CSS | TaskFlow | Mantener la jerarquía cuando la fecha o los filtros pasan a otra línea. |
| Foco visible | Contorno de 2 px CSS, separación general de 4 px CSS | TaskFlow | Identificar la posición de teclado. Dentro de listas se dibuja hacia dentro para evitar recortes. En colores forzados se usa `Highlight`. |
| Texto de ayuda y ejemplo | `#475569` sobre claro y `#a1a1aa` sobre oscuro, opacidad 1 | Paleta de TaskFlow | Eliminar la segunda atenuación que aplicaba el navegador a los ejemplos. |
| Contraste | 4,5∶1 para texto normal y 3∶1 para la información visual necesaria en los controles | WCAG [1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) y [1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) | Mantener legibles texto, estados y límites de los campos. |
| Casilla de tarea | Dibujo de 1,25 rem dentro de un control de 1,5 rem, equivalentes a 20 y 24 px CSS con raíz de 16 px. En la fila táctil el control mide 44 × 44 px CSS. | TaskFlow y WCAG [2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) | Ampliar el área real del control y conservar el tamaño visual. |
| Acciones táctiles principales | Objetivo propio de 44 × 44 px CSS | Inspirado en WCAG [2.5.5](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html), nivel AAA | Facilitar el uso con el dedo. La referencia AA de 2.5.8 es 24 × 24 px CSS con excepciones. La cuadrícula de siete días admite celdas más pequeñas que 44 px. |
| Panel de tarea | Modal hasta 940 px CSS, lateral desde 941 px CSS | Punto de cambio del diseño de TaskFlow | En móvil, `inert` desactiva la capa que queda detrás. En escritorio se puede seguir buscando mientras se consulta la tarea. |
| Paleta en ventana baja | Margen vertical de 8 px CSS hasta 420 px de alto | Ajuste de TaskFlow comprobado con zoom | En una ventana efectiva de 320 × 240 px la altura para opciones pasó de 55 a 137 px durante la revisión. |

El menú activo usa un indicador de forma además de color. En colores forzados, las casillas y selectores recuperan la apariencia nativa. Con movimiento reducido se omiten las animaciones de entrada. Las reglas comunes se mantienen en [estilos](../frontend/taskflow-web/src/styles.css), [distribución](../frontend/taskflow-web/src/layout.css) y [navegación](../frontend/taskflow-web/src/navigation.css). La [arquitectura Angular](../frontend/taskflow-web/ARQUITECTURA.md#foco-y-accesibilidad) explica qué componente gestiona cada interacción.

## Cómo repetir las pruebas

Desde la raíz, usa Node.js 24 y Chrome o indica una instalación de Chromium mediante `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. La primera orden instala las dependencias del cliente. La revisión breve inicia una web temporal y simula las respuestas para poder reproducir casos concretos.

```sh
npm run setup
npm run check:web
cd frontend/taskflow-web
npx playwright test e2e/accessibility.spec.ts e2e/contrast.spec.ts e2e/keyboard-navigation.spec.ts e2e/h-auth.spec.ts e2e/h-tasks.spec.ts e2e/h-catalog.spec.ts --workers=1
```

Para comprobar el sistema completo, vuelve a la raíz y ejecuta `npm test` con JDK 21 y Docker Compose v2. `npm run test:e2e` permite repetir la parte de navegador y colaboración con los servicios temporales. La [prueba de dos sesiones](../frontend/taskflow-web/checks/roles-browser.mjs) utiliza la API, PostgreSQL, WebSocket, correo local y dos perfiles independientes. Comprueba el 409 real, la descripción de **Guardar**, la conservación del borrador y el cambio de permisos. La [prueba de paginación](../frontend/taskflow-web/e2e/paging-real.spec.ts) añade otra tarea desde la API justo antes de pulsar **Mostrar más**. Las [pruebas de teclado](../frontend/taskflow-web/e2e/h-tasks.spec.ts) controlan el orden de las respuestas para cubrir también la eliminación de la última página y el vaciado de la lista. axe se instala como dependencia de desarrollo.

### Recorrido con teclado y lector

1. Abre el registro e intenta continuar con un correo inválido. Confirma el nombre, la corrección anunciada y el campo que recibe el foco.
2. En **Hoy**, llega al comienzo de la página y pulsa **Tab** hasta **Saltar al contenido**. Actívalo y comprueba que la siguiente pulsación continúa dentro de la vista.
3. Abre la paleta, escribe algo sin resultados, borra el término y busca **Calendario**. Prueba también flecha arriba mientras llegan sugerencias. **Enter** debe abrir la opción elegida.
4. En el calendario, usa flechas para moverte uno o siete días. **Inicio** y **Fin** recorren los extremos de la semana. **Re Pág** y **Av Pág** cambian de mes. **Enter** confirma. En el selector, **Esc** cancela sin modificar la fecha.
5. Abre el detalle en una ventana estrecha y recórrelo en ambos sentidos. Comprueba que no se puede enfocar el fondo. Cierra con **Esc**. Verifica también el cambio de tamaño mientras el panel sigue abierto.
6. Repite con 200 % y 400 % de zoom, colores forzados y movimiento reducido. Comprueba los textos largos, el cambio de tema, las listas vacías y el acceso al botón de cierre.

### Evidencia y límites

- En Linux se ejecutó Orca 48.1 en español con Chromium, AT-SPI y datos simulados. La transcripción de la salida de voz incluyó «Saltar al contenido enlace», «Hoy cabecera 1», «Pendiente. Prioridad Normal. Sin fecha», el título del detalle en móvil y «Vuelve a intentarlo» ante el conflicto simulado. Se revisó el texto entregado al sintetizador con la salida de audio silenciada.
- En una pantalla virtual se usó el zoom real de Chromium desde 1280 × 960. Se revisaron 31 estados entre la referencia y las ampliaciones a 640 × 480 y 320 × 240. Se comprobó el ancho de los contenedores y la posición del foco. El criterio de [redistribución del contenido](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) guía esta prueba.
- Una medición adicional repitió la geometría de los 27 estados en 16 anchos de 320 a 1920 px CSS, incluidos 540 y 541, 580 y 581, 940 y 941. En esas 432 observaciones se comprobó el ancho del documento y de los controles, el desbordamiento y la posición del elemento activo. No se detectaron desbordamientos horizontales ni foco fuera de la ventana en las capturas. Estas observaciones se cuentan aparte de los 108 análisis de axe.
- Queda validar con personas usuarias de lectores de pantalla, NVDA, VoiceOver y TalkBack, teclado virtual, control por voz, orientación e instalación de la PWA en dispositivos físicos. No se realizaron pruebas de usabilidad con usuarios finales.
