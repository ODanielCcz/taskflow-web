# Fase 1 · Monorepo y monolito modular

> Esta guía conserva los resultados de la primera fase. Consulta [la fase 2](fase-2.md) para las colas de notificaciones y las migraciones V11 y V12. El [arranque actual y el traslado de datos](fase-3.md) corresponden a la fase 3.

## Alcance

Angular y la API se desarrollan en un único repositorio. El navegador sigue usando el contrato HTTP de TaskFlow. Spring Boot despliega un proceso sobre PostgreSQL. Se mantienen los datos, los permisos, las cookies de sesión y las diez migraciones ya publicadas.

## Integración de las fuentes

Se partió de la web en `012acc9` y del backend en `46b0cab`, incluyendo los cambios locales del bloque E, la migración a JDBC y la arquitectura por funcionalidades de Angular. El inventario previo constaba de 229 archivos de la web y 208 de la API, sin contar dependencias, cachés, certificados ni secretos.

| Ubicación anterior | Ruta desde la raíz |
| --- | --- |
| Proyecto Angular | `frontend/taskflow-web` |
| Gradle, Kotlin, Flyway y licencia de la API | `backend/taskflow-api` |
| Composición de servicios, variables de ejemplo y flujos de CI | Raíz y `.github/workflows` |
| Configuración del proxy, métricas y herramientas de operación | `infrastructure/ops` |
| Documentación de la API y del sistema | `docs` |

El primer cambio integra el [prototipo de organización](architecture/prototipo-backend.md). Proyectos, etiquetas, colaboración e historial tienen casos de uso y controladores separados. Las escrituras conservan la sesión y la transacción originales. El historial recibe únicamente el usuario actual y un lector de eventos.

## Límites del backend

Las primeras reglas de ArchUnit detectaron acceso JDBC en el filtro de sesión, manejadores HTTP y trabajos programados fuera de los adaptadores de entrada, acoplamiento con detalles de usuarios y casos de uso que pedían todo el repositorio. Se separaron las responsabilidades y se volvieron a probar los recorridos afectados.

- `user.api` publica dos consultas de identidad para los adaptadores de autenticación. El núcleo de sesión comparte la normalización de correo y recibe puertos para verificar las credenciales y rotar la sesión.
- `TaskReader`, `TaskWriter` y `TaskTransitions` distinguen las consultas, las altas y bajas, y los cambios bajo bloqueo. Completar una tarea y crear la siguiente ocurrencia mantienen una sola transacción.
- `AccessAttempts` aplica las reglas de límites y auditoría. Cada adaptador JDBC conoce los vencimientos de su módulo. El planificador invoca la limpieza mediante el caso de uso común.
- `DispatchReminders` procesa lotes de hasta 50 avisos. El adaptador JDBC conserva la reserva y la comprobación de permisos previa al envío.

## Usar una instalación anterior

1. Guarda una copia verificable de PostgreSQL. Identifica el nombre del proyecto Compose que creó el volumen. El perfil de desarrollo conserva el nombre `taskflow` y el volumen `data`. La pila HTTPS usa `taskflow-stack` y el volumen `postgres`. Son bases independientes.
2. Si reutilizas el volumen de desarrollo, crea `.local/dev.env` en la raíz **antes** de arrancar. Conserva los valores anteriores de `TASKFLOW_DB_PASSWORD` y `TASKFLOW_JWT_SECRET`, uno por línea en formato `NOMBRE=valor`. La segunda clave representa 32 bytes en Base64. Restringe los permisos del archivo a tu usuario. Cambiar la contraseña en el archivo por sí solo deja intacta la contraseña del rol PostgreSQL existente.
3. Si usabas la pila HTTPS, traslada el directorio privado `.local` de la API a la raíz de la nueva copia. Conserva `stack.env` y el subdirectorio `tls`. Mantén los secretos fuera de Git. Para otra instalación nueva, el generador de PowerShell prepara sus propios valores.
4. Con el código actual, continúa en [actualizar desde V10](fase-2.md#actualizar-desde-v10). Detén cualquier instancia que escriba en esa base y valida la restauración antes del arranque. Para reproducir exclusivamente la fase 1, usa su revisión histórica.
5. Comprueba que la API indique `UP`, inicia sesión y valida las tareas de una cuenta conocida. Si aparece una base vacía, confirma el nombre del proyecto Compose y su volumen antes de seguir escribiendo datos.

Al cerrar la fase 1 las diez migraciones anteriores se conservaron byte por byte y la instalación quedó en V10. La fase 2 añade dos migraciones. Para datos anteriores a V4 consulta [la guía de propiedad](architecture/modulos-7-8.md). Evita usar la opción de borrado de volúmenes en una instalación con datos.

## Comprobaciones de la integración

| Comprobación | Evidencia |
| --- | --- |
| API | 229 pruebas en 27 suites sin fallos ni omisiones. Incluyen 19 pruebas de arquitectura con ArchUnit. |
| Análisis y cobertura | Detekt y ktlint correctos. JaCoCo cubre 1.818 de 1.849 líneas y 463 de 548 ramas. |
| Arranque | Cuatro pruebas de valores predeterminados, prioridad de variables, validación de puertos y asignación del entorno temporal. |
| Web | 92 pruebas unitarias, 121 comprobaciones de capas, 5 de carga diferida y una de instalación y reconexión de la PWA. |
| Contratos | Coinciden las 49 rutas, 61 operaciones, esquemas, respuestas y parámetros de OpenAPI. Solo se excluyó `servers` porque la prueba escucha en un puerto temporal. |
| Navegador | Pasaron 24 recorridos en Chromium, 5 con API real. Se verificaron registro, sesión, proyectos, historial, calendario, preferencias y borradores. |
| Colaboración | Dos pruebas adicionales con PostgreSQL y Mailpit. Una cubre entrega privada de correo. Otra retira el acceso mientras un editor tiene una tarea abierta. |
| Móvil | Se reprodujo una lectura de elementos que Angular ya había retirado durante la navegación. La prueba espera ahora la pantalla de proyectos y verifica todos los controles a 320 y 390 píxeles. Pasó 12 veces seguidas. |
| Contenedores | Imágenes de la web y la API, Nginx con HTTPS, PostgreSQL 17, Mailpit, Grafana y lectura de métricas desde Prometheus. Se comprobó el ciclo de inicio, estado y apagado con PowerShell 7.4. |
| Carga local | 876 solicitudes válidas de 876 en k6. Con 10.000 tareas y 5 usuarios virtuales durante 20 segundos, el percentil 95 fue de 37,48 ms. Es un ensayo de lecturas HTTP locales sin TLS ni renderizado. |
| Integración continua | Los archivos de GitHub Actions se validaron localmente con actionlint. La ejecución remota depende de la publicación del código. |

En un clon limpio, Docker asignó a PostgreSQL un puerto ocupado. El proveedor de Testcontainers admite ahora hasta tres intentos de arranque. En la comprobación se reservó un puerto a propósito, se observó el segundo arranque y se ejecutó una consulta real. Se conservó una sola ejecución de cada prueba.

Las pruebas de integración de Angular solicitan al sistema los cinco puertos locales de la web, la API, PostgreSQL, SMTP y Mailpit. Los reservan todos antes de liberarlos y arrancar los procesos. Se corrigió así una segunda colisión con el puerto de Mailpit que elegía Docker en modo sin privilegios.

La prueba de dos aceptaciones simultáneas de una invitación verifica que solo se crea una membresía y se registra un evento. Se añadió un caso determinista que fuerza la caducidad después del bloqueo del proyecto y comprueba que el adaptador rechaza la escritura.

El entorno temporal de `npm run test:e2e` admite 120 solicitudes de autenticación por minuto para ejecutar todas las cuentas desde una sola IP. El valor predeterminado del servidor sigue en 30. Las pruebas de integración de la API comprueban la respuesta 429. La verificación de contraseñas conserva su límite separado de diez solicitudes.

Consulta [el diseño de los módulos](architecture/monolito-hexagonal.md) y [el flujo de verificación desde la raíz](../README.md#verificar-los-cambios).

## Datos y trazabilidad

La prueba de migración restauró una copia de la base V10 en un volumen temporal separado. Se comparó el contenido de todas las tablas antes y después del arranque con `npm start`, del apagado con `npm stop` y de un segundo arranque con `npm run start:api`. Las tablas y las claves se conservaron. La base de partida quedó intacta.

La entrega de Git conserva ambos historiales y dos instantáneas de los cambios que estaban pendientes antes de unificar los proyectos. Para revisar las dos líneas de historia usa `git log --graph --oneline --all`. Los directorios del cliente y de la API son carpetas normales de un único repositorio. Cada aplicación mantiene su archivo de licencia. El archivo del cliente procede del material de documentación que acompañaba el proyecto.
