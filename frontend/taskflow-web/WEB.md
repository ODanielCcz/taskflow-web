# TaskFlow Web

El [arranque desde la raíz](../../README.md) configura ambos proyectos. Para iniciar solo el cliente usa Node 24 y Spring Boot en 127.0.0.1:8080. Desde PowerShell en esta carpeta ejecuta

```powershell
npm.cmd ci
npm.cmd start
```

Abre http://localhost:4200/login. El token de acceso queda en memoria. Al recargar una ruta protegida se renueva mediante una cookie HttpOnly y Secure. Se guarda un identificador aleatorio de sesión sin credenciales para coordinar pestañas. Usa localhost en desarrollo y HTTPS en despliegues. La recuperación y la verificación requieren que el servidor entregue el código.

## Uso con teclado y tacto

Las rutas identifican cada pantalla en la pestaña y al entrar se enfoca su encabezado. **Saltar al contenido** permite omitir la cabecera y la navegación. **Ctrl + K** o **⌘ + K** abre la paleta. En el calendario, usa las flechas para recorrer días y **Enter** para seleccionar. Puedes editar la fecha y la prioridad de una tarea sin arrastrar.

Consulta la [guía del bloque H](../../docs/bloque-h.md) para repetir los recorridos de lector de pantalla, contraste, teclado y móvil. La validación de accesibilidad con axe se ejecuta solo en las pruebas de navegador.

## Estructura de la aplicación

| Ruta bajo `src/app` | Responsabilidad |
| --- | --- |
| `core` | Sesión, interceptor, caché por perfil, avisos, preferencias y navegación común. |
| `shared/ui` | Átomos, moléculas, organismos y plantillas que se usan en varias áreas. |
| `shared` | Calendario local y validación de contraseñas. |
| `features/design` | Galería pública y datos de ejemplo. |
| `features/auth`, `features/account` | Registro, inicio de sesión, gestión de cuenta y sesiones. |
| `features/tasks`, `features/reminders` | Escritorio, tareas, planificación y avisos privados. |
| `features/projects`, `features/labels` | Catálogos separados de proyectos y etiquetas. |
| `features/collaboration`, `features/activity` | Miembros, invitaciones e historial paginado. |

Consulta [Arquitectura Angular](ARQUITECTURA.md) para seguir el recorrido de una petición entre capas. Dentro de una funcionalidad, `domain` reúne los modelos y reglas. `application` define casos de uso y contratos independientes de Angular. Los adaptadores de `infrastructure` conocen HTTP. Los servicios de `state` coordinan el estado, las acciones y las respuestas asíncronas. Las páginas componen la interfaz. Las carpetas de diseño atómico se crean donde existen componentes de ese nivel.

`ScopeFilters` combina los filtros del catálogo en el escritorio. `TaskListItem` compone la fila, el menú y los controles para mover fechas en el calendario. `ModalDialog` es una molécula compartida que devuelve el foco al control que abrió un formulario o la bandeja de avisos.

El calendario vuelve a comprobar el reloj al regresar de una pestaña suspendida y al llegar la medianoche local. El vencimiento inicial del editor se fija al abrir el borrador. El calendario y el tablero tienen estilos propios para evitar que afecten a los indicadores de carga.

## Recorrido

- Módulo 2. Explora /diseno y /diseno/hoy con datos de muestra. Los átomos de marca y controles se combinan en moléculas como PasswordField y Row, organismos como Editor y Detail y la plantilla Shell.
- Módulo 3. Sigue el guardado desde `Editor` hasta `Desk`, `TaskStore` y el puerto `TaskWriter`. `HttpTasks` envía título, descripción y plan en una sola petición. El caso de uso `CreateTask` conserva la clave de reintento de cada alta en `POST /api/tasks`. La edición usa `PUT /api/tasks/{id}` con los valores originales en `expected` y el número de versión en `expectedVersion`. Ante un conflicto 409, la web conserva el borrador y vuelve a consultar los datos. Revisa los cambios y vuelve a abrir la tarea para editar la última versión. El tablero usa `PATCH /api/tasks/{id}/priority` para cambiar solo la prioridad.
- Módulos 4 y 5. Access coordina los formularios. Session renueva el acceso y el interceptor añade la cabecera a la API. Las rutas privadas y Shell organizan la navegación.
- Módulos 6 y 7. Crea, edita, completa, elimina y restaura tareas. Selecciona una fila para gestionar subtareas. Ctrl K busca acciones y tareas. `TaskSearch` cancela la búsqueda de la paleta cuando cambia el texto. `TaskList` mantiene independientes las consultas del listado y `TaskSelection` gestiona el detalle. La web solicita páginas de 30 tareas y el servidor aplica los filtros antes de paginar. Los contadores y el calendario usan consultas agregadas. La caché en memoria agrupa solicitudes simultáneas por perfil y se invalida al guardar. Conserva las páginas y los detalles de tareas personales sin proyecto durante 15 segundos, con un máximo de 48 entradas. Los resultados con tareas de proyecto se consultan de nuevo al volver a abrir la vista para respetar las retiradas de permisos.
- Módulos 8 a 10. Estadísticas usa los contadores del servidor. En Tablero arrastra entre prioridades o usa Editar. Calendario muestra vencimientos por día local. Hoy agrupa también pendientes sin fecha y vencidas.
- Módulo 11. El avatar abre /cuenta para gestionar el perfil y las sesiones.
- El [bloque de organización](ORGANIZACION.md) añade las páginas de proyectos, etiquetas e historial. Los formularios, el tablero y la lista reutilizan los mismos datos de proyecto y etiqueta.
- En [planificación](PLANIFICACION.md) el calendario respeta la semana configurada, permite cambiar fechas y ofrece deshacer. El editor incorpora la regla de repetición y el panel de detalle gestiona los avisos personales.
- [Preferencias y PWA](PREFERENCIAS-PWA.md) explica la zona horaria, el inicio personalizado y la sincronización de borradores.
- Módulos 12 y 13. Ejecuta las comprobaciones siguientes. Las dos últimas necesitan Chrome o Chromium. La última usa una API con base desechable y elimina las cuentas que crea.

```powershell
npm.cmd run lint
node --test checks/layers.test.mjs
npm.cmd test -- --watch=false
npm.cmd run build -- --stats-json
node --test checks/lazy-routes.mjs
node --test checks/pwa.mjs
npx.cmd playwright test --workers=1
```

El comando `npm run lint` revisa también los tipos de las pruebas de navegador. Playwright inicia Angular con optimización de producción en el puerto 4291. Para usar un Chromium instalado en Linux ejecuta

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npx playwright test --workers=1
```

Para ejecutar solo los recorridos con datos simulados puedes añadir `--grep-invert 'registro, sesión, tareas y cuenta|API real'`. Para probar solo la integración usa `--grep 'registro, sesión, tareas y cuenta|API real'`. Estos recorridos usan el proxy real hacia la API de desarrollo. El recorrido de acceso comprueba la renovación de la cookie al recargar y la respuesta 204 al cerrar sesión. También confirma que se retiró la cookie y que, sin ella, un intento de renovación recibe 401. Si enlazas varios recorridos contra la misma API y aparece un 429, espera el intervalo que indica `Retry-After`.

En `e2e/live-recovery.spec.ts` se simula un corte de red mientras otra sesión crea una tarea mediante la API. También se interrumpe solo el canal para comprobar que **Actualizar ahora** vuelve a consultar por HTTP.

### Colaboración con dos cuentas locales

Con la API de pruebas en `127.0.0.1:8080`, Mailpit en `127.0.0.1:8025` y `npm start` en el puerto 4200, ejecuta en otra terminal

```bash
node --test --test-concurrency=1 checks/collaboration.mjs checks/roles-browser.mjs
```

La primera prueba verifica invitaciones, cambios de rol, un único correo al reprogramar y la retirada de permisos. La segunda mantiene dos ventanas abiertas para probar [la colaboración en tiempo real](../../docs/bloque-g.md). Mide 20 cambios de título hasta que se ven en la ventana de la invitada. Verifica que una escritura con una versión anterior devuelva 409 y conserve el borrador. Comprueba la transición a solo lectura, la recuperación del permiso y la retirada del acceso con el editor abierto. Ambas crean cuentas temporales y las eliminan al terminar. Los mensajes de prueba quedan en el buzón local.

Para otros puertos de la misma máquina usa `TASKFLOW_TEST_PORT`, `TASKFLOW_TEST_WEB_PORT` y `MAIL_PORT`. El proxy de Angular debe apuntar a esa misma API. Si usas Chromium, configura `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` como en el ejemplo anterior.

## Módulo 14

El flujo de GitHub Actions verifica y construye la imagen. Para compilar localmente usa `docker build -t taskflow-web .`. El Nginx de entrada se comunica con `api:8080` y `web:8080` en su red Docker. La imagen web independiente solo sirve los recursos de Angular. Configura HTTPS en el punto de entrada antes de publicar.
