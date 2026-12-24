# TaskFlow · Operación de los módulos 9 a 14

## Elegir el entorno

- El desarrollo con Gradle usa el PostgreSQL de `compose.yaml`, en 127.0.0.1:55432. Desde la raíz puedes iniciarlo con `npm run start:api`. El comando gestiona las claves de `.local/dev.env`. También puedes ejecutar `.\gradlew.bat bootRun` desde `backend/taskflow-api` con el servidor PostgreSQL activo y las variables TASKFLOW_DB_PASSWORD y TASKFLOW_JWT_SECRET configuradas. Para enviar correo necesita un servidor SMTP en 127.0.0.1:1025 o las variables SMTP descritas abajo.
- La composición completa usa su propia base y volumen. DBeaver accede por 127.0.0.1:55433 si se usa el comando de PowerShell. El buzón comparte el puerto 8025 con desarrollo. Ejecuta `npm stop` si está ocupado por ese entorno. Los usuarios creados en desarrollo no aparecen en esa base. Mailpit captura los mensajes localmente. La prueba automática registra una cuenta temporal y elimina solo esa cuenta.

En PowerShell 7.2 o superior con Java 21 y Docker Desktop, desde la raíz del repositorio, ejecuta lo siguiente.

```powershell
.\backend\taskflow-api\gradlew.bat -p backend/taskflow-api clean check jacocoTestReport bootJar
if ($LASTEXITCODE) { throw "Falló la verificación" }
if (!(Test-Path .local/stack.env)) { .\infrastructure\ops\New-LocalStack.ps1 }
.\infrastructure\ops\LocalStack.ps1 up
.\infrastructure\ops\Test-LocalStack.ps1
```

LocalStack usa el archivo ignorado `.local/stack.env` y no imprime sus claves. El certificado local para localhost y 127.0.0.1 dura 60 días. La prueba acepta el certificado autofirmado solo en loopback y no lo instala en Windows. Conserva el archivo de claves mientras conserves el volumen de PostgreSQL.

| Servicio | Acceso local |
| --- | --- |
| API | https://localhost:8443/api |
| Disponibilidad | https://localhost:8443/actuator/health |
| Mailpit | http://127.0.0.1:8025 |
| Grafana | http://127.0.0.1:3000/d/taskflow |
| Prometheus | Red de Compose, puerto 9090 |
| Métricas de la API | Red de Compose, puerto 9091 |

Grafana usa el usuario `admin` y la clave `GRAFANA_PASSWORD` del archivo local. Sus diez paneles muestran disponibilidad, tráfico, memoria, autenticación, latencia, límites, estado de las colas, publicación, entrega de avisos y tiempo de SMTP. Consulta [los indicadores y cómo atender incidencias](notificaciones-smtp.md).

```powershell
.\infrastructure\ops\LocalStack.ps1 status
.\infrastructure\ops\LocalStack.ps1 down
```

El apagado conserva los volúmenes. Si cambias código, vuelve a generar el JAR y ejecuta up.

## Módulo 9 · Planificación

Usa el JWT como Bearer. Crea la tarea con `POST /api/tasks` y guarda su identificador. Puedes enviar solamente el título o incluir descripción y planificación en la misma petición.

```json
{
  "title": "Estudiar JDBC",
  "description": null,
  "plan": { "priority": "HIGH", "dueDate": "2028-02-29", "category": "Estudio", "tags": ["kotlin", "api"] }
}
```

Para editar título, descripción y planificación juntos, envía la misma estructura a `PUT /api/tasks/{id}`. Incluye siempre `description` y `plan`. Usa `null` para borrar la descripción y `{}` para restablecer el plan. La web añade `expected`, una copia de esos tres campos con los valores al abrir el editor, y `expectedVersion`, el número de versión de la fila. Un cambio previo produce 409 y se conserva la versión almacenada. Un cliente que omite ambos controles puede reemplazar los valores vigentes. La edición conserva el estado de finalización.

| Operación | Ruta y cuerpo |
| --- | --- |
| Cambiar solo prioridad | PATCH /api/tasks/{id}/priority con {"priority":"HIGH","expectedVersion":1} |
| Mover fecha | PATCH /api/tasks/{id}/due-date con {"dueDate":"2028-03-01","expectedVersion":1} |
| Reemplazar planificación | PUT /api/tasks/{id}/plan con el JSON de abajo |
| Detalle y subtareas | GET /api/tasks/{id}/plan |
| Nueva subtarea | POST /api/tasks/{id}/subtasks con {"title":"Leer capítulo"} |
| Completar o reabrir | PATCH /api/tasks/{id}/subtasks/{item} con {"done":true} o {"done":false} |
| Quitar subtarea | DELETE /api/tasks/{id}/subtasks/{item} |
| Filtros | GET /api/tasks/search?q=leer&priority=HIGH&category=Estudio&tag=kotlin&dueBefore=2027-01-01&status=PENDING&page=0&size=20 |
| Estadísticas de tareas visibles | GET /api/tasks/stats |
| Enviar a papelera | DELETE /api/tasks/{id} |
| Consultar papelera | GET /api/tasks/trash con los mismos filtros |
| Restaurar | POST /api/tasks/{id}/restore |

```json
{
  "priority": "HIGH",
  "dueDate": "2026-12-31",
  "category": "Estudio",
  "tags": ["kotlin", "api"]
}
```

Prioridades LOW, NORMAL y HIGH. El vencimiento es una fecha sin hora. dueBefore excluye la fecha indicada. La búsqueda de texto ignora mayúsculas en título, descripción, categoría y etiquetas. Categoría y etiqueta requieren coincidencia exacta. Máximo 20 etiquetas sin comas y páginas de 1 a 100 resultados. Las etiquetas forman un conjunto sin orden garantizado. El borrado conserva el plan y las subtareas hasta la restauración o la eliminación definitiva de la cuenta.

## Módulos 10 y 11 · Cuentas y seguridad

| Operación | Petición |
| --- | --- |
| Consultar correo, verificación y rol | GET /api/users/me/settings |
| Solicitar verificación | POST /api/users/me/verification |
| Confirmar código | POST /api/auth/verify con {"code":"…"} |
| Solicitar recuperación | POST /api/auth/recovery con {"email":"ana@example.org"} |
| Restablecer | POST /api/auth/reset con {"code":"…","newPassword":"…"} |
| Cambiar contraseña | PUT /api/users/me/password con {"currentPassword":"…","newPassword":"…"} |
| Listar sesiones activas | GET /api/users/me/sessions |
| Revocar una renovación | DELETE /api/users/me/sessions/{id} |
| Revocar todas las sesiones y JWT | DELETE /api/users/me/sessions |
| Eliminar cuenta, tareas y sesiones definitivamente | DELETE /api/users/me con {"currentPassword":"…"} |
| Consultar últimos 100 eventos como ADMIN | GET /api/admin/audit |

Los códigos llegan por correo, vencen en 15 minutos y admiten un uso. Cada solicitud sustituye el código anterior del mismo tipo. Un 202 indica aceptación, no garantiza entrega SMTP. Los códigos de cuenta se envían tras confirmar la transacción. La cola persistente de la [fase 2](../fase-2.md) se aplica a los recordatorios personales. La verificación es opcional para mantener compatible el login actual.

Cambiar o recuperar la contraseña incrementa la versión de credenciales e invalida todas las sesiones y JWT anteriores. Revocar una sola sesión conserva la vigencia restante del JWT. El registro asigna USER. La promoción a ADMIN es una operación controlada de base de datos sobre un UUID verificado. No se promociona automáticamente a ninguna cuenta. El administrador tiene acceso al registro de auditoría y sigue sujeto al aislamiento de tareas.

El filtro admite por defecto 30 peticiones POST de autenticación por IP y minuto. Se configura con TASKFLOW_AUTH_LIMIT. Nginx añade un límite de 10 por minuto con ráfaga de 10. Cada hora se retiran códigos, sesiones y contadores vencidos y registros de auditoría de más de 90 días. Los eventos de login incluyen el resultado sin guardar la contraseña, el token ni el correo.

## Calidad y pruebas

Desde `backend/taskflow-api` con Docker activo

```powershell
.\gradlew.bat check jacocoTestReport
.\gradlew.bat test --tests "*FeaturesTest"
```

check ejecuta JUnit, las reglas de arquitectura, Detekt, las reglas de ktlint seleccionadas en .editorconfig y un umbral del 85 % de líneas con JaCoCo. Consulta build/reports/tests/test/index.html, build/reports/jacoco/test/html/index.html y build/reports/detekt.xml. La suite requiere Docker para Testcontainers.

## Módulos 12 a 14 · Despliegue y mantenimiento

En el perfil prod, Nginx termina TLS y publica la API y la comprobación de disponibilidad. El backend escribe registros ECS. Los puertos de aplicación y administración quedan internos. El endpoint de Prometheus se permite en el puerto de administración 9091. No publiques ese puerto ni el de la base. El proxy debe ser el único acceso HTTP externo, porque sobrescribe las cabeceras de reenvío.

El flujo `.github/workflows/taskflow.yml` ejecuta la validación en las solicitudes de cambio y en cada envío a GitHub. Reutiliza el flujo web, recoge el JAR probado e inicia las pruebas integradas del monorepo. Publicar en GHCR y desplegar exige iniciar Run workflow con deploy desde la rama predeterminada. Los informes de validación y el JAR quedan como artefactos.

Para habilitar el despliegue en un servidor real se necesitan los siguientes ajustes.

1. Conectar el repositorio a GitHub y habilitar Actions y acceso de escritura a paquetes para el trabajo publish.
2. Configurar el entorno production con aprobación y un runner privado Linux etiquetado taskflow-production, con Docker Compose, Bash y curl. El runner necesita acceso a /opt/taskflow y la variable TASKFLOW_HEALTH_URL con la URL HTTPS de salud.
3. Crear /etc/taskflow/production.env con permisos restringidos y las variables de .env.example. Usar una clave JWT nueva de 32 bytes en Base64, credenciales de producción y un directorio TLS absoluto con cert.pem y key.pem, certificado válido y cadena completa. SMTP debe admitir STARTTLS. Mailpit queda fuera del perfil de producción.
4. Respaldar PostgreSQL y revisar las migraciones antes de actualizar. El script despliega por digest, comprueba la salud por HTTPS y registra la referencia desplegada. Un fallo de salud marca el trabajo como fallido. El rollback de base y aplicación es manual y requiere verificar la compatibilidad del esquema.

La pila de producción inicia su propio volumen si no existe. Para migrar datos de desarrollo se requiere una exportación y restauración deliberadas. El nombre taskflow-stack debe ser exclusivo de esa instalación.
