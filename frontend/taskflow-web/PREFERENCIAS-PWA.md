# Preferencias y uso sin conexión

## Configurar la cuenta

En **Mi cuenta → Preferencias** elige la zona horaria, el inicio de la semana, la vista inicial, el tema y los canales de recordatorios. Pulsa **Guardar preferencias**. Los cambios se aplican a tu cuenta. Otros dispositivos los reciben al entrar, recuperar la conexión o volver a la pestaña. Si falla la carga inicial, se puede trabajar con los valores predeterminados y **Reintentar preferencias** antes de editar.

| Ajuste | Valor inicial | Comportamiento |
| --- | --- | --- |
| Zona horaria | La del dispositivo | Una zona IANA fija, por ejemplo `America/Mexico_City`, hace que **Hoy** cambie a la medianoche de esa zona en todos tus dispositivos. |
| Primer día | Lunes | Puedes elegir domingo. Cambian las columnas del calendario y del selector de fecha, además de las teclas Inicio y Fin del selector. |
| Vista inicial | Hoy | Se usa al entrar y abrir `/inicio`. Los enlaces directos conservan su destino. |
| Tema | Oscuro | Claro, oscuro o sistema. El modo sistema sigue los cambios del dispositivo. Cambiar el tema desde el menú fija claro u oscuro para la cuenta. |
| Avisos | En la aplicación | El correo se activa por separado y requiere una dirección verificada. |

Un vencimiento como `2028-02-29` conserva esa fecha al viajar. En cambio, una sesión que expira a las `2028-03-01T02:30Z` se muestra el 29 de febrero a las 20:30 en Ciudad de México. El reloj vuelve a calcular la siguiente medianoche cuando cambia la zona o se reactiva la pestaña, incluso si el día dura 23 o 25 horas.

### API

Aplica primero la migración Flyway V9 del backend. La tabla `user_preferences` tiene una fila por usuario y se elimina en cascada al borrar la cuenta. La primera lectura devuelve los valores iniciales aunque todavía no exista una fila.

- `GET /api/users/me/preferences` consulta las preferencias del usuario autenticado.
- `PUT /api/users/me/preferences` reemplaza el conjunto completo. Usa `null` para seguir la zona del dispositivo y los números 0 y 1 para domingo y lunes, respectivamente.
- `PATCH /api/users/me/preferences/theme` acepta por ejemplo `{"theme":"system"}`. El menú usa este endpoint para conservar los demás campos.

Los tres endpoints devuelven el conjunto completo. Una zona desconocida, vista no admitida, tema inválido o cuerpo incompleto devuelve 400 y mantiene los ajustes anteriores. Las vistas iniciales disponibles son `hoy`, `tareas`, `proximas`, `completadas`, `tablero`, `calendario`, `estadisticas` y `papelera`.

```json
{
  "timeZone": "America/Mexico_City",
  "firstDayOfWeek": 0,
  "initialView": "calendario",
  "theme": "system",
  "inAppNotifications": true,
  "emailNotifications": false
}
```

## Instalar TaskFlow

1. Abre la versión de producción en una ventana normal con conexión y un origen seguro, por HTTPS o en `localhost`. El modo de desarrollo deja el *service worker* desactivado. Chromium no ofrece la instalación en modo incógnito.
2. Elige **Instalar TaskFlow** en un navegador compatible. En iOS usa **Compartir → Agregar a la pantalla de inicio** en Safari.
3. Abre TaskFlow instalado e inicia sesión con conexión antes de usar la captura sin red. La aplicación instalada puede tener su propio almacenamiento.

## Guardar tareas sin red

En una sesión abierta, despliega **Sin conexión**. Si recargas sin red, verás una página de captura con la misma cola de borradores. Escribe un título de hasta 150 caracteres y pulsa **Guardar sin conexión**. Puedes **Descartar** cada borrador pendiente. La consulta del historial, las listas completas y la edición de tareas existentes requieren acceso a la API.

Cuando el navegador vuelve a tener red, la página sin conexión comprueba que `/inicio` responde antes de volver a la aplicación. Si el servidor sigue sin responder, reintenta con intervalos crecientes hasta 30 segundos mientras la página está visible. Si hay un título a medio escribir, espera a que lo guardes para que no se pierda.

Al recuperar la conexión con TaskFlow abierto, la aplicación intenta crear una tarea personal sin fecha por borrador. Si está cerrada, lo hará al volver a abrirla con la misma sesión. Si falla una petición, conserva el borrador y ofrece **Reintentar sincronización**. Solo desaparece tras recibir el identificador de la tarea creada. Cada reintento reutiliza la misma cabecera `Idempotency-Key` en `POST /api/tasks`. Despliega también la versión de la API que admite esta cabecera antes de habilitar la captura.

### Datos locales y cambios de cuenta

El navegador guarda en `localStorage` los títulos pendientes en texto claro, sus identificadores aleatorios y el vínculo con el identificador de cuenta y la sesión de ese navegador. Evita información sensible en un dispositivo compartido. Borrar los datos del sitio elimina los borradores locales. Si no hay una sesión identificada, la página sin conexión no permite ver ni crear borradores.

Al salir con tareas pendientes, la aplicación pide confirmación. Al cerrar, sustituir o caducar la sesión se descartan los borradores asociados cuando el navegador detecta ese cambio. Si, al recuperar la sesión, el servidor identifica otra cuenta, los borradores anteriores se descartan antes de sincronizar. Durante una sesión abierta se comprueba la identidad de cada token renovado con `GET /api/users/me` antes de repetir una escritura. La cola no se transfiere entre dispositivos.

El *service worker* guarda únicamente la página de captura, sus dos módulos públicos, el manifiesto y los dos iconos PNG. Las peticiones a la API van a la red. El token de acceso permanece en memoria y la cola solo contiene datos introducidos desde la captura. Al cambiar los recursos públicos de la página sin red, incrementa la versión de caché en `public/sw.js`.

## Ubicación del código

Los ajustes y borradores pertenecen a la sesión. `src/app/core/preferences.ts` y `src/app/core/offline.ts` mantienen su estado entre pantallas. Los formularios de cuenta viven en `src/app/features/account/presentation` y la captura reutilizable en `src/app/shared/ui/organisms/offline-panel.ts`. La cola local conserva su formato y el servicio de sincronización publica señales de lectura. Consulta [Arquitectura Angular](ARQUITECTURA.md).

## Comprobaciones

La actualización a `taskflow-offline-v4` incorpora las [cabeceras de producción](../../docs/operations/seguridad-produccion.md#2-qué-guarda-el-navegador) en las respuestas públicas sin conexión. La prueba de actualización parte de la caché v3 y conserva un borrador con su identificador original. Chromium informa de cualquier directiva CSP que bloquee un recurso durante el ensayo.

En el frontend, con las dependencias instaladas, ejecuta estos comandos. Ajusta la ruta de Chromium al equipo local.

```sh
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
npm test -- --watch=false
npx playwright test e2e/preferences.spec.ts
npm run build
node --test checks/pwa.mjs
```

Con el paquete de producción se comprobó también en un perfil nuevo de Chromium que el navegador acepta el manifiesto, selecciona el icono de la aplicación y no informa de impedimentos para instalarla. La instalación en una pantalla de inicio física queda por verificar en cada plataforma.

La última prueba sirve `dist/taskflow-web/browser` en un puerto local temporal y usa un perfil nuevo de Chromium con el *service worker* real y una API simulada. Comprueba que `Page.getInstallabilityErrors` no devuelve impedimentos, que se activa el *service worker* y que los iconos tienen las medidas previstas. Verifica también la recarga sin red, el descarte, la recuperación de una caída sin un nuevo evento de conexión, un reintento tras 503, el cambio de cuenta y la lista exacta de recursos en caché. En el backend, `./gradlew test --tests '*PreferencesApiTest'` comprueba con PostgreSQL y HTTP la validación, el aislamiento de cuentas y el borrado de los ajustes.
