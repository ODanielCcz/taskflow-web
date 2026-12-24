# API interna de recordatorios

Notificaciones pide permiso a la API de TaskFlow antes de cada intento SMTP y comunica el resultado final por separado. El navegador sigue usando la [bandeja de recordatorios](../../frontend/taskflow-web/PLANIFICACION.md). Las dos rutas internas quedan fuera de OpenAPI y Swagger.

## Acceso de servicio

Configura el mismo secreto aleatorio `TASKFLOW_SERVICE_KEY` en ambos procesos. Usa al menos 32 caracteres ASCII visibles, sin espacios. Guárdalo en el gestor de secretos del despliegue. La API comprueba una sola cabecera `X-TaskFlow-Service-Key` y rechaza las peticiones con `Authorization`, incluso si contienen un JWT válido de usuario. La clave del servicio tampoco autentica a un usuario.

Envía JSON por la red privada, sin seguir redirecciones ni publicar estas rutas en el proxy del navegador. En la pila HTTPS, el [bloque 4.3](../fase-4-3.md) exige `https://api:8080` y un certificado para `api` firmado por la CA interna. Solo durante la [rotación](../fase-4-3.md#rotar-la-clave-de-servicio), la API admite también `TASKFLOW_PREVIOUS_SERVICE_KEY`. Las respuestas llevan `Cache-Control` con `no-store`. Evita registrar cabeceras, cuerpos, direcciones y títulos.

Ambas operaciones aceptan opcionalmente una única cabecera `traceparent` de la llamada HTTP de Notificaciones. Solo continúa una [traza](trazas-adaptadores.md) tras validar la identidad del servicio. Su ausencia, duplicidad o formato inválido da lugar a otra raíz y no cambia la decisión de negocio. El enlace de diagnóstico es independiente de la clave de acceso y de los identificadores del recibo.

## Autorizar un intento

`POST /internal/v1/reminders/{id}/authorize` recibe el UUID del recordatorio en la ruta. El servicio conserva `taskId` y el instante exacto `dueAt` del evento. Genera `deliveryId` una sola vez por recordatorio y lo reutiliza en los reintentos y recibos. El `Message-ID` de SMTP sigue usando el UUID del recordatorio para mantener la compatibilidad con V12.

```json
{
  "taskId": "9da68047-dceb-4616-9784-a5c15056d752",
  "dueAt": "2026-12-24T09:15:00.123456Z",
  "deliveryId": "15ad605f-49c3-46f0-b01b-ab622816328a"
}
```

Una consulta válida devuelve HTTP 200. Solo `READY` aporta el contenido para ese intento.

| Respuesta | Acción |
| --- | --- |
| `{"decision":"READY","address":"ana@example.org","title":"Riego"}` | Usar la dirección y el título actuales si el servicio aún conserva su reserva. |
| `{"decision":"DEFER"}` | Esperar si el aviso es futuro o falta una dirección autorizada. La primera comprobación admite una espera dentro de la ventana. Si se retira el consentimiento durante un reintento, omitir el envío. |
| `{"decision":"STOP"}` | Detener el envío. El aviso caducó, dejó de estar disponible, cambió de identidad o fecha, pertenece a otra entrega o ya tiene un resultado final. |

[ReminderDelivery](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/delivery/application/ReminderDelivery.kt) usa los contratos públicos de Tareas y Usuarios. Tareas bloquea la fila del recordatorio y compara el identificador de tarea, el instante y la entrega. Tras cualquier espera, vuelve a consultar el estado de la tarea y el acceso del propietario o miembro del proyecto. La tarea debe seguir pendiente y fuera de la papelera. PostgreSQL comprueba que hayan pasado entre cero y 15 minutos desde la hora del aviso. Usuarios exige una cuenta activa, dirección verificada y avisos por correo habilitados.

La autorización guarda `CLAIMED` y vincula la entrega antes de devolver `READY`. La transacción termina antes de contactar con SMTP. Una nueva autorización del mismo `deliveryId` vuelve a comprobar todos los permisos. Un cambio posterior a la última comprobación puede coincidir con un envío ya iniciado. Si se pierde la respuesta, el servicio puede repetir la consulta con la misma identidad. La autorización no demuestra que SMTP haya aceptado un mensaje.

## Comunicar el resultado

`PUT /internal/v1/reminders/{id}/receipt` usa el mismo recordatorio y la misma identidad de entrega.

```json
{
  "deliveryId": "15ad605f-49c3-46f0-b01b-ab622816328a",
  "result": "SENT"
}
```

La API devuelve HTTP 204 sin cuerpo, también para recibos repetidos u obsoletos. Solo la entrega vinculada puede resolver una reserva. El primer cierre es definitivo.

| Resultado | Efecto sobre la bandeja |
| --- | --- |
| `SENT` | El servidor SMTP aceptó el correo. |
| `FAILED` | El envío falló o no pudo confirmarse. Se conserva la distinción en Notificaciones. |
| `OMITTED` | El estado visible vuelve a `null` y la entrega queda cerrada. Si aún no había reserva, solo se cierra un aviso ya caducado. Un evento antiguo no puede cancelar un aviso vigente. |

La [migración V13](../../backend/taskflow-api/src/main/resources/db/migration/V13__reminder_delivery_receipts.sql) añade `email_delivery_id` y `email_finalized` en `task_reminders`. Para las reservas `CLAIMED` de V12 con intentos previos en `RETRY`, `RESERVED` o `SENDING` conserva como identidad de entrega el UUID del aviso. Una reserva histórica sin esa evidencia queda bloqueada. Cambiar el UUID del recordatorio reinicia los marcadores y deja sin efecto las respuestas de versiones anteriores.

## Errores

Una petición mal formada devuelve HTTP 400 y las credenciales ausentes o incorrectas devuelven HTTP 401. La transacción tiene un límite de tres segundos y el cliente HTTP espera hasta cinco. Si PostgreSQL no puede completar la operación a tiempo, la API devuelve HTTP 503. Ante un error de autorización o una respuesta incompleta, el servicio debe abstenerse de enviar. Ante un fallo temporal al guardar el recibo, repite el mismo recibo sin volver a contactar con SMTP.
