# TaskFlow Web

Aplicación de tareas con Angular, TypeScript y Tailwind CSS. Incluye agenda, calendario, tablero por prioridad, búsqueda y gestión de sesiones.

## Desarrollo

Usa Node 24 y una API TaskFlow compatible con las consultas del dashboard y el encabezado X-TaskFlow-Web. Con la API en el puerto 8080 ejecuta en PowerShell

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

```powershell
Set-Location ../taskflow
.\ops\Start-TaskFlow.ps1
```

Abre https://localhost:8443/login con el certificado local. El proxy de entrada deriva /api/ a Spring Boot y las rutas de Angular al contenedor web. El contenedor estático por sí solo no proporciona autenticación ni datos.

## Calidad

GitHub Actions valida el lint, la dirección de dependencias, las pruebas unitarias, la compilación, la imagen y las pruebas de navegador independientes del backend. El flujo de registro y sesión usa una API desechable en local.

## Licencia

TaskFlow Web se distribuye bajo la licencia [MIT + NO CLAUDE (MITNC-1.0)](LICENSE). La sección 2 detalla las exclusiones aplicables.
