# TaskFlow

TaskFlow permite organizar tareas personales y proyectos compartidos. El monorepo contiene un cliente Angular y dos aplicaciones Spring Boot con Kotlin, Spring JDBC, PostgreSQL 17 y migraciones Flyway propias.

En la [fase 3](docs/fase-3.md) **Notificaciones se ejecuta como servicio independiente**. La API guarda los cambios de las tareas y los publica en RabbitMQ. Notificaciones comprueba los permisos vigentes con la API antes de cada intento de correo. Angular sigue conectado a la misma API. La campana, el registro, el inicio de sesión y los códigos de cuenta siguen funcionando cuando Notificaciones está detenido.

El [bloque 4.1](docs/fase-4-1.md) permite seguir un recordatorio desde su programación hasta el recibo. La pila HTTPS reúne métricas de Prometheus, trazas de Tempo y registros de Loki en Grafana. El arranque de desarrollo mantiene desactivada la exportación OTLP de forma predeterminada.

La [fase 4](docs/fase-4.md) reúne las comprobaciones de operación. El [bloque 4.2](docs/fase-4-2.md) mide la disponibilidad por HTTPS y la puntualidad de los recordatorios.

El [bloque 4.3](docs/fase-4-3.md) protege las llamadas a la API y las conexiones de RabbitMQ en Docker. Si actualizas una pila anterior, sigue la [guía de actualización](docs/fase-4-3.md#preparar-o-actualizar-la-pila-local).

El [bloque 5.1](docs/fase-5-1.md) reúne Angular, la API y Notificaciones en una misma versión. El despliegue comprueba el sitio y la PWA antes de permitir el acceso. Si falla una comprobación, intenta recuperar la versión anterior cuando las dos bases siguen siendo compatibles.

El [bloque F](docs/bloque-f.md) añade paginación por cursor y una prueba de carga con proyectos compartidos. Si actualizas una base con datos, [prepara V17](docs/bloque-f.md#actualizar-la-api) antes de arrancar la API.

El [bloque G](docs/bloque-g.md) actualiza tareas, proyectos, permisos e historial entre sesiones sin recargar la página. Requiere la migración V18 de la API y un proxy que admita WebSocket en `/api/live`. [Prueba el recorrido con dos cuentas](docs/bloque-g.md#probar-con-dos-cuentas).

El [bloque H](docs/bloque-h.md) mejora el uso con teclado, lector de pantalla y tacto. Para probarlo, pulsa **Tab** hasta **Saltar al contenido**, abre la paleta con **Ctrl + K** y elige **Calendario**. Las flechas recorren las fechas. **Enter** elige un día.

El [bloque I](docs/bloque-i.md) centraliza permisos en Kotlin. Angular usa las capacidades de cada respuesta para mostrar acciones y reaccionar a cambios de acceso. Consulta la [decisión de arquitectura](docs/decisions/001-capacidades-y-adaptadores.md) y los [diagramas](docs/architecture/capacidades-y-dashboard.md).

La [revisión integral](docs/architecture/revision-integral.md) cubre Angular, los dos servicios y la operación. Incluye las mediciones de consultas, los casos de pérdida de acceso y las pruebas de recuperación. Antes de actualizar una instalación con datos, [prepara la migración V19](docs/operations/despliegue-reversion.md#antes-de-actualizar-a-v19).

La [guía de seguridad y preparación para producción](docs/operations/seguridad-produccion.md) recorre el inicio de sesión por HTTPS, la actualización de la PWA y el ensayo de reversión. Incluye los criterios para abrir el servicio a usuarios reales.

## Empezar

**Si conservas datos de V12**, sigue [la guía de migración](docs/fase-3.md#actualizar-desde-v12) antes del primer arranque. Desde la fase 3, revisa [los cambios de observabilidad](docs/fase-4-1.md#actualizar-desde-la-fase-3) y [la actualización a V16 y V4](docs/fase-4-2.md#actualizar-desde-el-bloque-41). Conserva el nombre de tu proyecto de Compose, las claves privadas y una copia restaurable de tus datos.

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
| [backend/transport](backend/transport) | Conexiones AMQP y AMQPS, confianza TLS, declaración de colas en desarrollo e instrumentación OpenTelemetry de los adaptadores. |
| [infrastructure/dev](infrastructure/dev) | Arranque, traslado de datos y pruebas aisladas. |
| [infrastructure/ops](infrastructure/ops) | HTTPS, Nginx, paneles de Grafana, reglas de Prometheus, Collector, Loki, Tempo y pruebas de carga. |
| [docs](docs/TaskFlow.md) | Memoria del proyecto, decisiones y contratos. |

## Verificar los cambios

Ejecuta `npm run setup` al obtener el código o cambiar el archivo de bloqueo del cliente. Las pruebas de navegador usan Google Chrome. Para usar Chromium define `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` con la ruta del ejecutable.

| Comando en la raíz | Resultado |
| --- | --- |
| `npm run start:api` | Inicia ambos servicios y sus dependencias sin Angular. |
| `npm run start:web` | Inicia solo Angular y su proxy local. |
| `npm run build` | Genera ambos JAR y la aplicación Angular de producción. |
| `npm run build:api` o `npm run build:notifications` | Empaqueta un servicio. |
| `npm run check` | Ejecuta las cuatro verificaciones siguientes. Necesita Docker, PowerShell 7.2 o superior y las dependencias del cliente instaladas. |
| `npm run check:dev` | Comprueba puertos, claves y aislamiento de las configuraciones. |
| `npm run check:backend` | Ejecuta JUnit, ArchUnit, Testcontainers, Detekt, ktlint y JaCoCo y empaqueta los dos JAR. Admite las variantes `check:api` y `check:notifications`. |
| `npm run check:web` | Comprueba lint, tipos, dependencias, pruebas unitarias, compilación, carga por ruta y PWA. |
| `npm run check:ops` | Comprueba Compose, despliegue, alertas, consultas, paneles y correlación. Requiere Docker y PowerShell 7.2 o superior (`pwsh`). |
| `npm run test:release` | Compila las tres aplicaciones y ensaya el despliegue, dos fallos, la reversión manual y la recuperación tras un corte. Comprueba que se conserve la sesión. |
| `npm run test:release -- --browser` | Repite el ensayo con un navegador abierto. Crea una cuenta y una tarea con Angular, recarga tras cada cambio y comprueba la sesión, la tarea y el canal WSS autenticado. |
| `npm run test:restore` | Prueba la copia y la restauración en dos proyectos temporales de Docker en Linux o WSL. |
| `npm run test:e2e` | Ejecuta recorridos de navegador, colaboración entre cuentas, reconexión y correo en un entorno temporal. |
| `npm run test:live` | Mide la entrega de cambios, interrumpe el lector compartido y comprueba la recuperación con tres cuentas. |
| `npm run test:dashboard-load -- 1000000 --upgrade` | Carga un millón de tareas en V16, comprueba la actualización a V19 y mide el tablero. |
| `npm run test:recovery` | Ensaya el traslado de V12, reinicios, fallos de RabbitMQ, API y SMTP, cambios de permiso y eventos repetidos. |
| `npm run test:delivery-load -- 5000` | Mide 200 avisos con dos instancias de Notificaciones. Usa `30000` para el intervalo predeterminado. |
| `npm test` | Ejecuta `npm run check`, la integración en navegador y el ensayo de recuperación. Los ensayos de carga, despliegue y restauración completa se ejecutan aparte. |

La integración crea un proyecto de Compose con credenciales y puertos locales temporales. Al terminar retira sus contenedores y volúmenes. Tu entorno de desarrollo puede permanecer encendido.

## Seguir una entrega en Grafana

Con PowerShell 7.2 o superior y los puertos de la [pila HTTPS local](docs/operations/bloque-d.md) libres, ejecuta lo siguiente desde la raíz del monorepo.

```powershell
./infrastructure/ops/Start-TaskFlow.ps1
./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo
```

La prueba registra y elimina una cuenta temporal. Comprueba en [Objetivos de servicio](http://127.0.0.1:3000/d/taskflow-slo) los ocho objetivos, el resultado HTTPS y la fecha de la última lectura de puntualidad. Comprueba un único correo en Mailpit, valida en Grafana los nueve tramos y sus registros e imprime el identificador de traza. Abre [Diagnóstico y alertas](http://127.0.0.1:3000/d/taskflow-ops) o pega ese identificador en [Explorar](http://127.0.0.1:3000/explore) con la fuente Tempo. Usa `admin` y `GRAFANA_PASSWORD` de `.local/stack.env`. La opción `-CheckTrace` requiere el muestreo local predeterminado de `1.0`.

## Guías

- [Bloque H, accesibilidad y navegación móvil](docs/bloque-h.md)
- [Bloque G y colaboración en tiempo real](docs/bloque-g.md) · [Bloque F y rendimiento del tablero](docs/bloque-f.md)
- [Fase 5 y piloto privado](docs/fase-5.md) · [Ensayo de las tres aplicaciones](docs/fase-5-1.md) · [Procedimiento de producción](docs/operations/despliegue-reversion.md)
- [Correo autenticado y Mailpit](docs/fase-4-5.md) · [Preparar y comprobar el proveedor SMTP](docs/operations/proveedor-smtp.md)
- [Copia y restauración de las dos bases](docs/operations/copias-recuperacion.md) · [Ensayo de recuperación](docs/fase-4-4.md)
- [Objetivos y alertas de servicio](docs/operations/objetivos-servicio.md) · [Sonda HTTPS](docs/operations/sonda-https.md)
- [Bloque 4.1](docs/fase-4-1.md) · [Métricas y alertas](docs/operations/metricas-alertas.md) · [Diagnóstico con Loki y Tempo](docs/operations/telemetria.md) · [Instrumentación de los adaptadores](docs/architecture/trazas-adaptadores.md)
- [Fase 3 y actualización de datos](docs/fase-3.md) · [Eventos RabbitMQ](docs/architecture/eventos-rabbitmq.md) · [API interna](docs/architecture/api-interna-recordatorios.md) · [Operación de SMTP y colas](docs/operations/notificaciones-smtp.md)
- [Arquitectura hexagonal](docs/architecture/monolito-hexagonal.md) · [Contratos de recordatorios](docs/architecture/contratos-recordatorios.md) · [Arquitectura Angular](frontend/taskflow-web/ARQUITECTURA.md)
- [Bloque E](docs/bloque-e.md) · [Permisos e historial](docs/bloque-e-organizacion.md) · [Calendario y recordatorios](frontend/taskflow-web/PLANIFICACION.md) · [Trabajo sin conexión](frontend/taskflow-web/PREFERENCIAS-PWA.md)
- [Arranque por HTTPS con PowerShell](docs/operations/bloque-d.md) · [Operación, métricas y despliegue](docs/operations/modulos-9-14.md)
- [Fase 1](docs/fase-1.md) · [Fase 2](docs/fase-2.md) · [Curso original](docs/TaskFlow.pdf)

## Licencia

TaskFlow se distribuye bajo la licencia [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). La sección 2 detalla las exclusiones aplicables.

La [API](backend/taskflow-api/LICENSE), [Notificaciones](backend/taskflow-notifications/LICENSE) y el [cliente Angular](frontend/taskflow-web/LICENSE) incluyen copias idénticas de esta licencia.
