# TaskFlow API

API de tareas, proyectos compartidos, preferencias, actividad y sesiones. Usa Kotlin sobre Java 21, Spring Boot, Spring JDBC con `JdbcTemplate` y PostgreSQL 17. Flyway aplica las migraciones al arrancar.

El [bloque E](docs/bloque-e.md) documenta las nueve funciones, los contratos REST y su verificación. Consulta [organización y permisos](docs/bloque-e-organizacion.md) para conocer los roles, las invitaciones y las etiquetas.

## Arranque local

Usa JDK 21, Docker con Compose y Bash. Para una **base nueva** genera las variables en la terminal que vaya a iniciar la API. Conserva la contraseña si vas a reutilizar el volumen. Si ya tienes datos, usa tus valores actuales.

```bash
export TASKFLOW_DB_PASSWORD="$(openssl rand -hex 24)"
export TASKFLOW_JWT_SECRET="$(openssl rand -base64 32)"
docker compose up -d --wait db mail
bash gradlew bootRun
```

El perfil local conecta con PostgreSQL en `127.0.0.1:55432`. La API escucha en `127.0.0.1:8080`. Comprueba su estado desde otra terminal con `curl -fsS http://127.0.0.1:8080/actuator/health`. La verificación de correo, la recuperación de contraseña y los recordatorios por correo necesitan un servidor SMTP. Mailpit escucha en `127.0.0.1:1025` y muestra los mensajes de prueba en http://127.0.0.1:8025. Los mensajes permanecen en el buzón local. El servicio `mail` es opcional y se activa al nombrarlo en el comando de Compose. Si usas otro servidor SMTP, inicia solo `db`.

Para usar Angular en desarrollo, ejecuta `npm ci` y `npm start` desde el repositorio vecino `taskflow-web` con Node 24. Abre http://localhost:4200/login. Actualiza primero el backend y deja que Flyway aplique V8 a V10 antes de usar la web de este bloque. Haz una copia de seguridad previa si el esquema ya contiene datos.

La [guía de operación](docs/operations/modulos-9-14.md) cubre el entorno alternativo con HTTPS, Mailpit y métricas. En PowerShell 7.2 o posterior se inicia con `./ops/Start-TaskFlow.ps1` con ambos repositorios en carpetas hermanas.

Para detener los servicios locales, cierra la web y la API. Ejecuta `docker compose --profile local down` en la carpeta de la API para incluir Mailpit en el apagado. El volumen de PostgreSQL permanece disponible. Para volver a arrancar usa las mismas claves y el comando `docker compose up -d --wait db mail`. El buzón local es temporal.

## Estructura

En `src/main/kotlin/com/danidev/taskflow`, `task`, `user` y `auth` agrupan las funcionalidades. Los casos de uso dependen de puertos de aplicación. Los controladores HTTP y los repositorios JDBC son adaptadores. `shared` contiene el contrato para obtener el usuario activo.

- Sigue una edición desde `PlanningController.edit` por `EditTaskService` hasta `JdbcTaskRepository.update`. La comparación de los valores originales y la escritura se ejecutan bajo el mismo bloqueo de fila.
- Para estudiar la recurrencia, sigue `CompleteTaskService` hasta `Task.nextOccurrence` y `JdbcTaskRepository.complete`. La tarea actual y su sucesora se escriben en la misma transacción.
- `Reminders` recibe la hora civil y la zona. `JdbcReminders` guarda el instante en la cuenta activa. `ReminderOutbox` reserva el correo y vuelve a consultar los permisos antes de entregarlo.
- Sigue el registro desde `UserController` por `UserService` hasta `JdbcUserRepository.insert`. La restricción de correo único de PostgreSQL resuelve los registros simultáneos.
- Para cambiar el esquema agrega una migración en `src/main/resources/db/migration`. La [guía de persistencia](docs/architecture/modulos-7-8.md) explica la asignación de propietario en instalaciones antiguas.

## Verificación

```bash
bash gradlew check jacocoTestReport bootJar
```

La verificación incluye pruebas de arquitectura, análisis estático y pruebas con PostgreSQL real mediante Testcontainers. Requiere un motor Docker activo. Los informes quedan en `build/reports` y el ejecutable en `build/libs/taskflow.jar`.

Consulta la [revisión de arquitectura y calidad](docs/revision-integral.md) para ver los cambios en los dos repositorios, las mediciones y las limitaciones.
