# TaskFlow Web

Aplicación de tareas con Angular, TypeScript y Tailwind CSS. El bloque E añade proyectos compartidos, etiquetas, preferencias, tareas recurrentes, recordatorios, calendario interactivo, historial y captura sin conexión.

| Guía | Contenido |
| --- | --- |
| [Arquitectura Angular](ARQUITECTURA.md) | Funcionalidades, contratos, estado y pruebas de dependencias. |
| [Organización](ORGANIZACION.md) | Proyectos, invitaciones, roles, etiquetas e historial. |
| [Planificación](PLANIFICACION.md) | Recurrencia, avisos y cambios de fecha con ratón o teclado. |
| [Preferencias y PWA](PREFERENCIAS-PWA.md) | Ajustes de cuenta, instalación, trabajo sin red y sincronización. |

## Desarrollo

Usa Node 24 y la API TaskFlow con Flyway V8 a V10. Actualiza primero el backend. Esta versión de la web usa `plan` al crear, `PUT /api/tasks/{id}` al editar y `PATCH /api/tasks/{id}/priority` al cambiar la prioridad. Una API anterior puede ignorar el plan durante la creación.

La API también debe admitir las consultas del dashboard y el encabezado `X-TaskFlow-Web`. Con la API en el puerto 8080 ejecuta en PowerShell

```powershell
npm.cmd ci
npm.cmd start
```

Con la API local de Docker en el puerto 8443 usa en su lugar

```powershell
npm.cmd ci
npm.cmd start -- --proxy-config proxy.stack.local.json
```

Abre http://localhost:4200/login. Consulta [WEB.md](WEB.md) para conocer la estructura, los módulos y las pruebas.

## Docker

La imagen compila Angular y sirve archivos estáticos en el puerto interno 8080. Para desplegarla con la API, coloca taskflow-web junto al repositorio taskflow. Se requiere una versión del backend que incluya compose.web.yaml y ops/Start-TaskFlow.ps1.

Si el proxy de tu entorno usa una autoridad de certificación propia, puedes montar el archivo de certificados solo durante la instalación de dependencias con BuildKit. En Debian, con la autoridad ya instalada en el sistema, ejecuta

```bash
docker build --secret id=npm_ca,src=/etc/ssl/certs/ca-certificates.crt -t taskflow-web:local .
```

Para levantar el conjunto con PowerShell ejecuta

```powershell
Set-Location ../taskflow
.\ops\Start-TaskFlow.ps1
```

Abre https://localhost:8443/login con el certificado local. El proxy de entrada deriva /api/ a Spring Boot y las rutas de Angular al contenedor web. El contenedor estático por sí solo no proporciona autenticación ni datos.

## Calidad

GitHub Actions valida el lint, la dirección de dependencias, las pruebas unitarias, la compilación, las dependencias que carga cada ruta, la imagen y las pruebas de navegador independientes del backend. Los recorridos con la API real crean cuentas temporales y las eliminan al finalizar. Usa una base de pruebas. La PWA requiere una compilación de producción y un contexto seguro como HTTPS o localhost.
