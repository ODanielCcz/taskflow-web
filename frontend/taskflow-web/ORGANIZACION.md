# Organización de tareas y colaboración

La organización se incorporó en V8. El [bloque G](../../docs/bloque-g.md) utiliza V18 para mantener al día las ventanas abiertas. Actualiza el proxy, la API y la web según la [guía de operación](../../docs/bloque-g.md#actualizar-la-api-y-el-proxy). Las tareas que ya existían permanecen sin proyecto y las etiquetas de texto conservan sus nombres.

## Cómo trabajar en equipo

1. En **Proyectos** elige **Nuevo proyecto**, asigna un nombre, icono y color, y guárdalo. Selecciona el nombre del proyecto para abrir sus tareas. La tarjeta muestra el número de tareas completadas y el avance porcentual.
2. En **Miembros**, introduce el correo de la otra persona y elige **Solo lectura** o **Edición**. La invitación aparece dentro de TaskFlow y caduca a los 14 días. Comunica a la persona que tiene una invitación pendiente, ya que la invitación en sí no genera un correo.
3. Desde la cuenta invitada, verifica ese mismo correo en **Mi cuenta**. Abre **Proyectos** y acepta o rechaza la invitación. Si la pantalla ya estaba abierta, la invitación aparece automáticamente. También puedes usar **Actualizar proyectos e invitaciones**.
4. Como propietario puedes cambiar los permisos, retirar accesos o cancelar invitaciones desde **Miembros**. Cualquier miembro invitado puede elegir **Salir del proyecto** para perder el acceso.
5. Al archivar se conservan los miembros y las tareas. Las altas de tareas e invitaciones quedan en pausa. En **Archivados** puedes consultar las tareas y el historial, o restaurar el proyecto si eres el propietario.

Las tareas, las invitaciones, los miembros y los permisos se actualizan al recibir un aviso. Si dos personas editan la misma tarea, el servidor protege la primera versión guardada. La segunda persona conserva su borrador mientras siga teniendo permiso de escritura. Una baja retira las tareas correspondientes del escritorio y el historial.

## Etiquetas e historial

- Crea etiquetas en **Etiquetas** o escríbelas en una tarea, separadas por comas. Cada tarea admite hasta 20 etiquetas. Los nombres admiten hasta 40 caracteres y distinguen mayúsculas. Cambiar un nombre o color en tu catálogo actualiza las tareas de tu propiedad que usan esa etiqueta.
- Pulsa el nombre de una etiqueta para filtrar las tareas. Puedes combinar el filtro de etiqueta con un proyecto concreto o con **Sin proyecto**.
- En **Historial** puedes revisar la actividad reciente y filtrar por proyecto. Para seguir los cambios de una tarea, pulsa su título en el historial. Las horas se muestran según tu zona horaria. **Mostrar más** recupera los cambios más antiguos.

## Contratos del bloque E

| Función       | Ruta de Angular                         | Operaciones de la API                                                                                    |
| ------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| E1. Proyectos | `/proyectos`                            | Consultar y crear en `/api/projects`, editar, archivar o restaurar mediante `PUT /api/projects/{id}`.    |
| E2. Compartir | Miembros e invitaciones en `/proyectos` | `/api/projects/{id}/members`, `/api/projects/{id}/invitations` y `/api/invitations`.                     |
| E3. Etiquetas | `/etiquetas`                            | Consultar y crear en `/api/tags`, renombrar o cambiar de color en `/api/tags/{id}`.                      |
| E8. Historial | `/historial`                            | Consultar `/api/activity` con `projectId` o `taskId` opcionales. Las páginas contienen hasta 30 cambios. |

## Decisiones de interfaz y estado

- Cada proyecto es un espacio de colaboración. Su propietario administra los permisos. Los editores pueden trabajar con tareas del proyecto y los lectores pueden consultarlas. El servidor decide el acceso de cada petición.
- El selector de asignación usa los proyectos activos que permiten crear tareas. Para editar una tarea propia permite cambiarla entre proyectos propios o dejarla sin proyecto. Una tarea de otro propietario conserva su asignación. Archivar conserva las tareas y su vínculo.
- El filtro de proyectos distingue todos los proyectos, tareas sin proyecto y un proyecto concreto. El editor acepta nombres de etiquetas escritos a mano, sugerencias por prefijo y botones de selección. El color de una etiqueta depende del propietario de la tarea. Una misma palabra puede tener colores distintos en proyectos de cuentas distintas.
- En `src/app/features` cada área define sus contratos. `ProjectReader` y `LabelReader` cargan los catálogos. Sus editores obtienen `ProjectWriter` y `LabelWriter`. `SharingStore` coordina las invitaciones y los accesos mediante `Collaboration`. `ActivityStore` pagina eventos a través de `ActivityReader`.
- El escritorio combina los lectores en `TaskCatalog`. Las reglas de asignación que comparten el botón y el selector están en `features/tasks/domain/assignment.ts`. Las consultas y escrituras de cada vista reutilizan `core/state/requests.ts`. Consulta [Arquitectura Angular](ARQUITECTURA.md).
- La molécula `ScopeFilters` combina el selector de proyecto y las etiquetas. `ModalDialog` gestiona el foco y el cierre en los formularios de organización y en la bandeja de recordatorios.
- Las respuestas fuera de orden o de una sesión anterior se descartan. El catálogo carga proyectos y etiquetas por separado. Si una petición falla, la otra sigue siendo útil. Las escrituras invalidan la caché de tareas y recargan la información afectada. La web comparte consultas simultáneas, pero solo reutiliza entre visitas las páginas y detalles de tareas personales sin proyecto. Al recibir un 403 o 404 cierra el editor de la tarea afectada y actualiza los datos visibles.

## Comprobaciones

Ejecuta estos comandos desde la raíz de la web con las dependencias instaladas. Playwright usa Chrome de forma predeterminada. En Linux con Chromium puedes definir `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium` en el entorno.

```bash
npm test -- --watch=false --include='src/app/features/tasks/presentation/molecules/organization-fields.spec.ts' --include='src/app/features/tasks/state/task-catalog.spec.ts' --include='src/app/features/tasks/domain/assignment.spec.ts'
npm test -- --watch=false --include='src/app/features/projects/**/*.spec.ts' --include='src/app/features/labels/**/*.spec.ts' --include='src/app/features/activity/**/*.spec.ts' --include='src/app/feature-scope.spec.ts'
npx playwright test e2e/organization.spec.ts
```

Las pruebas unitarias cubren la selección de proyectos, sugerencias por propietario, estados de carga, respuestas fuera de orden y paginación. Las pruebas de navegador simulan la API para reproducir la gestión de proyectos, las invitaciones en móvil, los permisos de lectura, el cambio y la retirada de permisos, y las etiquetas de varias cuentas.

La siguiente prueba necesita la API local actualizada en el puerto 8080. Crea una cuenta temporal, inicia sesión, guarda una tarea en un proyecto, cambia su etiqueta, comprueba el historial y elimina la cuenta de prueba al terminar.

```bash
npx playwright test e2e/organization-real.spec.ts
```

Para probar la colaboración y el correo juntos, usa una API local con base de pruebas, SMTP dirigido a Mailpit y el buzón HTTP de Mailpit disponible en el mismo equipo. Los valores predeterminados son 8080 para la API y 8025 para la bandeja. Puedes cambiarlos con `TASKFLOW_TEST_PORT` y `MAIL_PORT`.

```bash
node --test checks/collaboration.mjs
```

La prueba crea dos cuentas temporales. Comprueba que una persona sin verificar no puede aceptar la invitación, solicita el código por SMTP, verifica el correo y prueba el cambio de lector a editor. Reprograma el aviso y verifica que llega un único correo a su destinatario. Después retira el acceso al proyecto, comprueba la desaparición de los avisos y el historial compartido y elimina las cuentas. La entrega puede tardar hasta el próximo ciclo de revisión de 30 segundos. Usa solo un buzón local de pruebas.

### Dos sesiones reales

Usa dos contextos de Chromium con almacenamiento separado. Inicia la web local contra la misma API que utiliza la prueba y conserva Mailpit como servidor SMTP. La prueba espera la web en el puerto 4200. Puedes ajustar este valor con `TASKFLOW_TEST_WEB_PORT`. Si utilizas Google Chrome omite la variable de Chromium.

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium node --test checks/roles-browser.mjs
```

El propietario invita desde el navegador. La otra cuenta verifica su correo de pruebas en Mailpit y acepta la invitación desde una vista móvil. La prueba comprueba el modo de lectura, el ascenso a editor y la retirada de acceso mientras ese editor tiene un borrador abierto. Al intentar guardar, la API debe devolver 404, la interfaz debe cerrar el editor y el propietario debe conservar el texto original. La cuenta retirada tampoco debe obtener la tarea ni su actividad. Ambos recorridos de colaboración comparten `checks/local-accounts.mjs`, que registra y elimina las cuentas temporales.
