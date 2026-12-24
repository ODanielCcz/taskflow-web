# TaskFlow

Aplicación de tareas personales y proyectos compartidos. Este monorepo contiene el cliente Angular y una API de Spring Boot organizada por funcionalidad. El backend usa Kotlin, Spring JDBC y PostgreSQL 17. Flyway actualiza el esquema al iniciar la API.

## Empezar

Necesitas Node.js 24 con npm, JDK 21 y Docker con Compose v2. Ejecuta estos comandos desde la raíz del monorepo. En PowerShell puedes usar `npm.cmd`.

```bash
npm run setup
npm start
```

Abre [TaskFlow](http://127.0.0.1:4200/login) y elige **Crear cuenta**. [Mailpit](http://127.0.0.1:8025) recibe los mensajes de verificación, recuperación y recordatorio. La [salud de la API](http://127.0.0.1:8080/actuator/health) debe indicar `UP`. El [contrato OpenAPI](http://127.0.0.1:8080/swagger-ui/index.html) está disponible con el perfil local.

En una instalación nueva, `npm start` compila el JAR, genera las claves en `.local/dev.env` y levanta PostgreSQL, Mailpit, la API y el servidor de Angular. El cliente recarga los cambios al guardar. Para recompilar Kotlin, reinicia el comando. Usa **Ctrl+C** para detener Angular y la API. Con `npm stop` detienes los contenedores y conservas el volumen de datos.

**Si ya tienes una base de datos**, guarda una copia y revisa [la migración desde dos repositorios](docs/fase-1.md#usar-una-instalación-anterior) antes del primer arranque. Conserva las claves anteriores. Los archivos de `.local` son privados.

Si algún puerto está ocupado, puedes configurar `TASKFLOW_WEB_PORT` (4200), `TASKFLOW_API_PORT` (8080), `TASKFLOW_DB_PORT` (55432), `SMTP_PORT` (1025) y `MAIL_PORT` (8025) en tu terminal. El proxy de desarrollo de Angular sigue el puerto de la API. Para otra instalación independiente puedes cambiar `COMPOSE_PROJECT_NAME` y usar otro directorio de trabajo. Después del primer inicio puedes guardar esos ajustes en `.local/dev.env`, una línea por variable. La terminal tiene prioridad sobre el archivo.

En VS Code, abre la raíz y ejecuta la tarea **TaskFlow · Preparar** una vez. La configuración **TaskFlow · Web y API locales** usa Chrome y el puerto web predeterminado 4200. Si personalizas el puerto, usa `npm start` y abre la dirección que imprime la terminal. La tarea **TaskFlow · Verificar** ejecuta `npm test`.

## Mapa del repositorio

| Carpeta | Contenido |
| --- | --- |
| [frontend/taskflow-web](frontend/taskflow-web/README.md) | Angular 22, funcionalidades con carga diferida, diseño atómico y PWA. |
| [backend/taskflow-api](backend/taskflow-api/README.md) | Monolito modular, casos de uso, adaptadores, Gradle y migraciones. |
| [infrastructure/dev](infrastructure/dev) | Comandos locales para iniciar y probar ambas aplicaciones. |
| [infrastructure/ops](infrastructure/ops) | Herramientas de Docker, HTTPS, Nginx, métricas y pruebas de carga. |
| [docs](docs/TaskFlow.md) | Memoria del proyecto, decisiones y contratos. |

## Verificar los cambios

Ejecuta `npm run setup` después de obtener el código o cambiar el archivo de bloqueo del cliente. Las pruebas de navegador usan Google Chrome. Si prefieres Chromium, define `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` con la ruta del ejecutable.

| Comando en la raíz | Resultado |
| --- | --- |
| `npm run start:api` | Inicia PostgreSQL, Mailpit y el backend. |
| `npm run start:web` | Inicia solo Angular y su proxy local. |
| `npm run build` | Genera el JAR y la aplicación Angular de producción. |
| `npm run check:dev` | Comprueba los puertos, el nombre del proyecto y la prioridad de los ajustes locales. |
| `npm run check:api` | JUnit, ArchUnit, Testcontainers, Detekt, ktlint, JaCoCo y JAR. |
| `npm run check:web` | Lint, tipos, reglas de dependencias, pruebas unitarias, compilación, carga por ruta y PWA. |
| `npm run test:e2e` | Compila la API y ejecuta los recorridos de navegador, colaboración y correo en un entorno temporal. |
| `npm test` | Ejecuta la verificación completa de los dos proyectos y su integración. |

La integración crea su propio proyecto de Compose, base PostgreSQL, buzón y claves en puertos locales dinámicos. Al terminar retira sus contenedores y su volumen. Puedes tener abierto tu entorno de desarrollo mientras se ejecuta.

## Guías

- [Fase 1 y resultados](docs/fase-1.md) · [Arquitectura hexagonal y dependencias](docs/architecture/monolito-hexagonal.md) · [Arquitectura Angular](frontend/taskflow-web/ARQUITECTURA.md)
- [Bloque E](docs/bloque-e.md) · [Permisos e historial](docs/bloque-e-organizacion.md) · [Calendario y recordatorios](frontend/taskflow-web/PLANIFICACION.md) · [Trabajo sin conexión](frontend/taskflow-web/PREFERENCIAS-PWA.md)
- [Arranque por HTTPS con PowerShell](docs/operations/bloque-d.md) · [Operación, métricas y despliegue](docs/operations/modulos-9-14.md) · [Curso original](docs/TaskFlow.pdf)
- [Licencia de la API](backend/taskflow-api/LICENSE) y [licencia del cliente](frontend/taskflow-web/LICENSE)
