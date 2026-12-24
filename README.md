# TaskFlow

TaskFlow permite organizar tareas personales y proyectos compartidos. El monorepo contiene un cliente Angular y dos aplicaciones Spring Boot con Kotlin, Spring JDBC, PostgreSQL 17 y migraciones Flyway propias.

En la [fase 3](docs/fase-3.md) **Notificaciones se ejecuta como servicio independiente**. La API guarda los cambios de las tareas y los publica en RabbitMQ. Notificaciones comprueba los permisos vigentes con la API antes de cada intento de correo. Angular sigue conectado a la misma API. La campana, el registro, el inicio de sesión y los códigos de cuenta siguen funcionando cuando Notificaciones está detenido.

## Empezar

**Si ya tienes datos**, sigue [la guía para actualizar desde V12](docs/fase-3.md#actualizar-desde-v12) antes del primer arranque. Conserva el nombre de tu proyecto de Compose, las claves privadas y una copia restaurable de tus datos.

Necesitas Node.js 24 con npm, JDK 21 y Docker con Compose v2. Desde la raíz del monorepo ejecuta estos comandos. En PowerShell puedes usar `npm.cmd`.

```bash
npm run setup
npm start
```

Abre [TaskFlow](http://127.0.0.1:4200/login) y elige **Crear cuenta**. En [Mailpit](http://127.0.0.1:8025) puedes leer los correos de verificación, recuperación y recordatorio. La [documentación OpenAPI](http://127.0.0.1:8080/swagger-ui/index.html) se habilita con el perfil local.

En una instalación nueva, `npm start` compila los dos JAR, genera las claves de `.local/dev.env` y levanta las dos bases, RabbitMQ, Mailpit, la API, Notificaciones y Angular. El navegador recarga los cambios del cliente al guardar. Para recompilar Kotlin, reinicia el comando. Con **Ctrl+C** detienes Angular y las dos JVM. Con `npm stop` detienes los contenedores y conservas los volúmenes de desarrollo.

| Servicio local | Puerto inicial | Variable |
| --- | ---: | --- |
| [Angular](http://127.0.0.1:4200/login) | 4200 | `TASKFLOW_WEB_PORT` |
| [Salud de la API](http://127.0.0.1:8080/actuator/health) | 8080 | `TASKFLOW_API_PORT` |
| [Salud de Notificaciones](http://127.0.0.1:8081/actuator/health) | 8081 | `TASKFLOW_NOTIFICATIONS_PORT` |
| PostgreSQL de la API | 55432 | `TASKFLOW_DB_PORT` |
| PostgreSQL de Notificaciones | 55436 | `TASKFLOW_NOTIFICATIONS_DB_PORT` |
| RabbitMQ, protocolo AMQP | 5672 | `TASKFLOW_RABBIT_PORT` |
| Mailpit, recepción SMTP | 1025 | `SMTP_PORT` |
| Mailpit, buzón web | 8025 | `MAIL_PORT` |

Puedes cambiar los puertos en tu terminal o, después del primer inicio, en `.local/dev.env`, una variable por línea. La terminal tiene prioridad para los puertos y `COMPOSE_PROJECT_NAME`. El proxy de Angular sigue el puerto de la API. Para otra instalación independiente usa otro directorio, nombre de proyecto y puertos libres.

En VS Code, abre la raíz y ejecuta la tarea **TaskFlow · Preparar** una vez. La configuración **TaskFlow · Web y API locales** usa Chrome y el puerto web predeterminado 4200. Si personalizas el puerto, usa `npm start` y abre la dirección que imprime la terminal. La tarea **TaskFlow · Verificar** ejecuta `npm test`.

## Mapa del repositorio

| Carpeta | Contenido |
| --- | --- |
| [frontend/taskflow-web](frontend/taskflow-web/README.md) | Angular 22, funcionalidades con carga diferida, diseño atómico y PWA. |
| [backend/taskflow-api](backend/taskflow-api/README.md) | API modular, usuarios, sesiones, tareas, proyectos, actividad y autorización de envíos. |
| [backend/taskflow-notifications](backend/taskflow-notifications/README.md) | Consumidor de eventos, entregas por SMTP y recibos. |
| [backend/transport](backend/transport) | Conexión AMQP y declaración de colas compartidas por los adaptadores. |
| [infrastructure/dev](infrastructure/dev) | Arranque, traslado de datos y pruebas aisladas. |
| [infrastructure/ops](infrastructure/ops) | Imágenes, HTTPS, Nginx, métricas y pruebas de carga. |
| [docs](docs/TaskFlow.md) | Memoria del proyecto, decisiones y contratos. |

## Verificar los cambios

Ejecuta `npm run setup` al obtener el código o cambiar el archivo de bloqueo del cliente. Las pruebas de navegador usan Google Chrome. Para usar Chromium define `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` con la ruta del ejecutable.

| Comando en la raíz | Resultado |
| --- | --- |
| `npm run start:api` | Inicia ambos servicios y sus dependencias sin Angular. |
| `npm run start:web` | Inicia solo Angular y su proxy local. |
| `npm run build` | Genera ambos JAR y la aplicación Angular de producción. |
| `npm run build:api` o `npm run build:notifications` | Empaqueta un servicio. |
| `npm run check:dev` | Comprueba puertos, claves y aislamiento de las configuraciones. |
| `npm run check:backend` | Ejecuta JUnit, ArchUnit, Testcontainers, Detekt, ktlint y JaCoCo y empaqueta los dos JAR. Admite las variantes `check:api` y `check:notifications`. |
| `npm run check:web` | Comprueba lint, tipos, dependencias, pruebas unitarias, compilación, carga por ruta y PWA. |
| `npm run check:ops` | Valida las configuraciones de Compose y de despliegue. Para las comprobaciones de PowerShell instala `pwsh`. |
| `npm run test:e2e` | Ejecuta recorridos de navegador, colaboración y correo en un entorno temporal. |
| `npm run test:recovery` | Ensaya el traslado de V12, reinicios, fallos de RabbitMQ, API y SMTP, cambios de permiso y eventos repetidos. |
| `npm run test:delivery-load -- 5000` | Mide 200 avisos con dos instancias de Notificaciones. Usa `30000` para el intervalo predeterminado. |
| `npm test` | Verifica el entorno de desarrollo, ambos servicios y Angular. Ejecuta la integración y el ensayo de recuperación. Las pruebas de operación y carga se ejecutan aparte. |

La integración crea un proyecto de Compose con credenciales y puertos locales temporales. Al terminar retira sus contenedores y volúmenes. Tu entorno de desarrollo puede permanecer encendido.

## Guías

- [Fase 3 y actualización de datos](docs/fase-3.md) · [Eventos RabbitMQ](docs/architecture/eventos-rabbitmq.md) · [API interna](docs/architecture/api-interna-recordatorios.md) · [Operación de SMTP y colas](docs/operations/notificaciones-smtp.md)
- [Arquitectura hexagonal](docs/architecture/monolito-hexagonal.md) · [Contratos de recordatorios](docs/architecture/contratos-recordatorios.md) · [Arquitectura Angular](frontend/taskflow-web/ARQUITECTURA.md)
- [Bloque E](docs/bloque-e.md) · [Permisos e historial](docs/bloque-e-organizacion.md) · [Calendario y recordatorios](frontend/taskflow-web/PLANIFICACION.md) · [Trabajo sin conexión](frontend/taskflow-web/PREFERENCIAS-PWA.md)
- [Arranque por HTTPS con PowerShell](docs/operations/bloque-d.md) · [Operación, métricas y despliegue](docs/operations/modulos-9-14.md)
- [Fase 1](docs/fase-1.md) · [Fase 2](docs/fase-2.md) · [Curso original](docs/TaskFlow.pdf)

## Licencia

TaskFlow se distribuye bajo la licencia [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). La sección 2 detalla las exclusiones aplicables.

La [API](backend/taskflow-api/LICENSE), [Notificaciones](backend/taskflow-notifications/LICENSE) y el [cliente Angular](frontend/taskflow-web/LICENSE) incluyen copias idénticas de esta licencia.
