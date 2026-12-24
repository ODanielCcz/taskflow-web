# Bloque E · Proyectos, colaboración, etiquetas y actividad

Un proyecto comienza como un espacio personal. Su propietario puede invitar a otras cuentas a consultar o editar las tareas del proyecto. El servidor identifica a quien actúa a través de `CurrentUser`.

## E1 · Organización personal

Flyway V8 añade `projects` y una columna opcional `tasks.project_id`. Las tareas anteriores se conservan sin proyecto. Una clave foránea compuesta comprueba que el proyecto y la tarea tengan el mismo propietario, incluso en una escritura directa a PostgreSQL.

- El nombre se recorta y admite hasta 80 caracteres. Una cuenta no puede repetir un nombre aunque cambie las mayúsculas.
- Los colores se guardan como seis dígitos hexadecimales. El icono identifica uno de los pictogramas del cliente.
- Archivar mantiene las tareas asociadas, los miembros y la actividad. Un archivo puede restaurarse. El archivado impide asignaciones nuevas, invitaciones nuevas y aceptar invitaciones pendientes.
- Los contadores excluyen la papelera. La vista de cada usuario incluye sus proyectos y aquellos de los que sigue siendo miembro.

## E2 · Espacios compartidos

| Operación | Propietario | Editor | Lector |
| --- | --- | --- | --- |
| Consultar el proyecto, sus tareas, los miembros y la actividad | Sí | Sí | Sí |
| Crear, modificar y completar tareas del proyecto | Sí | Sí | No |
| Programar o cancelar un recordatorio propio | Sí | Sí | Sí |
| Transferir tareas entre proyectos del mismo propietario | Sí | No | No |
| Invitar, revocar y cambiar roles | Sí | No | No |
| Abandonar el proyecto | No | Sí | Sí |
| Renombrar, archivar y restaurar el proyecto | Sí | No | No |

Las invitaciones se gestionan dentro de la aplicación. El destinatario puede registrarse después de la invitación y debe verificar su correo para verla y aceptarla. Se valida la dirección normalizada de la cuenta con sesión activa. El identificador de una invitación no acredita su propiedad. Cada invitación caduca a los 14 días. El propietario puede anularla y el destinatario puede rechazarla. Tras la aceptación, la autorización se comprueba en cada operación contra la membresía vigente.

La tarea pertenece a la cuenta propietaria del proyecto incluso cuando la crea un editor. Solo esa cuenta puede moverla a otro proyecto propio o dejarla sin proyecto. Los recordatorios son privados. Flyway V10 cancela los de los colaboradores al mover una tarea y los del miembro que abandona el proyecto o pierde su acceso. Volver al proyecto no recupera esos avisos.

## E3 · Etiquetas con color

El catálogo pertenece a la cuenta propietaria de cada tarea. La migración lee las etiquetas ya presentes en `tasks.tags`, incluidas las de la papelera, y conserva la distinción entre mayúsculas y minúsculas. Las etiquetas que se escriben directamente en una tarea se incorporan al catálogo con color `#64748B`. Cada etiqueta tiene identidad estable. Renombrarla actualiza las tareas vinculadas en la misma transacción.

Una cuenta invitada recibe los colores de las etiquetas usadas en las tareas activas de sus proyectos compartidos. No recibe el catálogo privado completo de otro propietario ni puede modificarlo.

## E8 · Historial de actividad

La tabla `project_activity` está separada de la auditoría de seguridad. Los disparadores de PostgreSQL registran los cambios de proyectos, miembros, tareas, subtareas y etiquetas en la misma transacción. El adaptador establece `taskflow.actor` de forma local a la transacción. Al reutilizar una conexión no se conserva la identidad de la solicitud anterior.

El historial registra el tipo de operación, el título, el momento y detalles breves de cambios como el vencimiento. Evita copiar las descripciones completas y los correos de las invitaciones. El lector del historial aplica los permisos actuales antes de paginar. Para los miembros también comprueba que la tarea siga en el proyecto donde ocurrió el cambio. Al trasladar una tarea de Diseño a Publicación, el equipo de Diseño deja de ver su historial. El de Publicación ve el traslado y las modificaciones posteriores. La cuenta propietaria conserva toda la secuencia.

Los nombres de quienes realizan los cambios y de los miembros afectados se consultan por referencia. Al eliminar una cuenta invitada, PostgreSQL borra ambas referencias sin eliminar las tareas del proyecto. La actividad conserva el hecho y la fecha, y muestra «Cuenta no disponible» en lugar del nombre anterior.

## Contrato HTTP

Todas las rutas usan el prefijo `/api` y el token de acceso de la cuenta activa. Las creaciones devuelven 201 con `id` y `Location`. Los cambios y las eliminaciones devuelven 204. Las colecciones sin datos devuelven una lista vacía. Los identificadores de proyectos, cuentas, invitaciones y etiquetas son UUID.

| Método y ruta | Entrada o resultado |
| --- | --- |
| `GET /projects` | Identidad, propietario, nombre, color, icono, estado de archivo, rol actual, total y completadas. |
| `POST /projects` | `name`, `color` e `icon`. Los dos últimos usan por defecto `#64748B` y `folder`. |
| `PUT /projects/{id}` | `name`, `color`, `icon` y `archived`. El icono admite letras ASCII, dígitos, guion y guion bajo, hasta 24 caracteres. |
| `GET /projects/{id}/members` | Lista de integrantes con `id`, `name` y `role`, incluido `OWNER`. |
| `PUT /projects/{id}/members/{userId}` | `role` con valor `EDITOR` o `VIEWER`. |
| `DELETE /projects/{id}/members/{userId}` | El propietario retira un permiso o el propio miembro abandona el proyecto. |
| `GET /projects/{id}/invitations` | Invitaciones enviadas y pendientes, solo para el propietario. |
| `POST /projects/{id}/invitations` | `email` y `role`. El vencimiento se calcula en el servidor. |
| `GET /invitations` | Invitaciones recibidas vigentes en proyectos activos. La respuesta incluye nombre del propietario, nombre del proyecto, rol y vencimiento. |
| `POST /invitations/{id}/accept` | Consume la invitación y añade la membresía en la misma transacción. |
| `DELETE /invitations/{id}` | Rechaza o anula la invitación. El mantenimiento periódico elimina las caducadas. |
| `GET /tags` | `id`, `ownerId`, `name` y `color`. Una etiqueta se identifica por cuenta y nombre exacto. |
| `POST /tags`, `PUT /tags/{id}` | `name` de 1 a 40 caracteres sin comas y `color` hexadecimal. |
| `GET /activity` | Filtros opcionales `projectId` y `taskId`. Página inicial `page=0` con `size=30`, máximo 100. Devuelve `items` y `hasMore`, de más reciente a más antiguo. |

Los datos inválidos generan 400. Los nombres duplicados y el archivo de un proyecto ante una invitación generan 409. En la administración de miembros e invitaciones, la API devuelve 404 cuando la operación no está disponible para esa cuenta. Esto evita revelar recursos privados. Un lector que intenta modificar una tarea visible recibe 403.

### Ejemplo de uso

Crea el proyecto con `POST /api/projects`.

```json
{
  "name": "Aprender Angular",
  "icon": "book",
  "color": "#0F766E"
}
```

Para crear una tarea con `POST /api/tasks`, sustituye el identificador de ejemplo por el obtenido en el paso anterior.

```json
{
  "title": "Revisar formularios",
  "plan": {
    "projectId": "9bbf0a2c-852b-440e-87f4-5ff8aa3a63dc",
    "tags": ["Angular", "Práctica"]
  }
}
```

Para consultar una vista filtrada usa `projectId` en `/api/tasks/page`, `/api/tasks/month` o `/api/tasks/counters`. En mes y contadores incluye también `day` con fecha ISO local. Para mostrar las tareas personales sin proyecto usa `unassigned=true`. Ambos filtros de proyecto son excluyentes.

## Verificación

Con Java 21 y Docker activos ejecuta desde el directorio de la API

```bash
bash gradlew test --tests '*OrganizationApiTest'
```

Las pruebas de integración usan PostgreSQL real mediante Testcontainers y llamadas HTTP con distintas sesiones. Cubren filtros y contadores, permisos sin renovar el token, aceptación simultánea, destinatarios que aún no tienen cuenta, eliminación de cuentas y etiquetas en papelera. También comprueban con tres usuarios la privacidad del historial y los avisos al mover una tarea o retirar y restituir el acceso. La preparación de estas pruebas marca correos como verificados solo en su base desechable. La entrega y el consumo de códigos se validan por separado en `FeaturesTest`.

La prueba de migración crea un esquema aislado dentro de la misma base desechable. Aplica V1 a V7 e inserta datos anteriores al bloque E. Tras aplicar V8 comprueba que las tareas siguen sin proyecto, que el catálogo conserva las etiquetas de la papelera y que la migración no genera actividad ficticia. Al terminar se revierte la transacción completa.
