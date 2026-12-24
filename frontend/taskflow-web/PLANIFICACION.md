# Calendario, repetición y avisos personales

Estas funciones usan la API de TaskFlow con las migraciones V8 a V10. El [catálogo de organización](ORGANIZACION.md) explica quién puede editar una tarea compartida. La [guía de preferencias](PREFERENCIAS-PWA.md) explica cómo elegir la zona horaria y los canales de aviso.

## Crear una serie

1. Abre **Nueva tarea** en una lista o en el calendario. Si vienes de un proyecto editable o de una etiqueta, el editor conserva ese filtro como valor inicial.
2. Elige un vencimiento y en **Repetición** selecciona **Diaria**, **Semanal** o **Mensual**. Guarda.
3. Marca la tarea como completada. La aplicación conserva la ocurrencia terminada. La próxima aparece en la fecha que le corresponda, por lo que puede quedar fuera de la vista actual.

La siguiente ocurrencia conserva el título, descripción, proyecto, etiquetas, prioridad y categoría. Comienza sin subtareas ni avisos privados. Si completas tarde, se avanza un período a partir del vencimiento anterior. Una tarea mensual con fecha inicial de 31 de enero de 2028 pasa al 29 de febrero y después al 31 de marzo. Cambiar la fecha manualmente redefine el día de referencia.

Para detener la serie, edita la tarea pendiente y selecciona **Sin repetición**. Si se completan dos solicitudes al mismo tiempo, solo la primera genera la sucesora. El servidor comunica el conflicto de la segunda petición.

## Mover un vencimiento

Abre **Calendario** y elige el día de origen. Usa el asa a la izquierda de la tarea para arrastrarla a otro día visible. Si usas el teclado, enfoca **Cambiar fecha**, pulsa Intro, avanza con Tab y elige la fecha en el campo. Pulsa **Mover**. El campo también permite cambiar de mes o año.

El calendario sigue mostrando la fecha de origen y vuelve a calcular los contadores. El aviso **Deshacer cambio de fecha** revierte el último movimiento mientras sigues en la vista y la tarea mantiene la versión esperada. Si alguien la modifica antes, la aplicación vuelve a consultar la información y conserva esa modificación.

## Programar un aviso privado

Abre una tarea pendiente. En **Mi recordatorio** elige fecha y hora y pulsa **Programar aviso**. Revisa la zona que aparece debajo del campo. Puedes cambiarla en **Mi cuenta → Preferencias**. También puedes programar un aviso personal en una tarea de solo lectura.

- La campana abre la bandeja de tus avisos pendientes y vencidos. Si activas los avisos en la aplicación, su contador indica cuántos quedan por revisar. La bandeja se actualiza al abrirla, al volver a la pestaña, al recuperar red y cada 30 segundos mientras la vista de tareas está activa.
- **Reprogramar** sustituye la alarma personal. **Cancelar aviso** elimina un aviso futuro. **Descartar** retira uno vencido. Cada versión tiene su propio identificador.
- El aviso conserva su instante al viajar. Si cambias el vencimiento se desplaza el mismo número de días civiles en la zona del aviso. Si el nuevo momento ya pasó, se cancela. Al completar, quitar la fecha, enviar a la papelera o perder acceso se cancelan los avisos afectados.
- Para recibir correo, activa el canal y verifica la dirección de tu cuenta. Se necesita un servidor SMTP configurado. La campana funciona dentro de TaskFlow. No solicita permisos de notificación del sistema.

## Recorrido por el código

| Función | Punto de entrada | Estado y persistencia |
| --- | --- | --- |
| Crear o editar | `Editor` → `Desk` | `TaskStore.save`, `CreateTask` y `HttpTasks` incluyen proyecto y recurrencia en `plan`. Cada creación conserva su `Idempotency-Key` durante los reintentos del mismo borrador. |
| Mover | `TaskCalendar` y `TaskListItem` con `MoveDate` | `TaskStore.reschedule` y `undoDate` llaman a `PATCH /api/tasks/{id}/due-date` con la versión esperada. |
| Avisos | `ReminderForm` y `ReminderInbox` | `ReminderStore` coordina el puerto `Reminders` y el adaptador `HttpReminders`. Las consultas tardías se ignoran al cambiar de sesión o completarse una consulta más reciente. |

Los componentes y el estado de los recordatorios están en `src/app/features/reminders`. El escritorio aporta la fecha de vencimiento al formulario. Las reglas de planificación de tareas y los conflictos de versión permanecen en `features/tasks`. Un conflicto de versión retira el aviso para deshacer el cambio de fecha de esa tarea.

## Pruebas

Con Node 24 y las dependencias instaladas, las pruebas unitarias se ejecutan sin API. Para la prueba de navegador se requiere el backend del bloque E con una base de pruebas en el puerto 8080 y Chrome o Chromium. Los tres recorridos crean cuentas temporales independientes. El segundo comprueba las preferencias y el cambio de tema desde el menú en otra sesión. El tercero comprueba la captura sin red con una compilación de producción.

```bash
npm test -- --watch=false --include='src/app/features/tasks/state/task-store.spec.ts' --include='src/app/features/tasks/application/create-task.spec.ts' --include='src/app/features/reminders/state/reminder-store.spec.ts'
npx playwright test e2e/scheduling-real.spec.ts --workers=1
```

Playwright usa Chrome de forma predeterminada. Si usas Chromium en Linux, define `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium` en el entorno.
