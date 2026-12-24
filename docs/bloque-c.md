# Sesión web y consultas del dashboard

La web usa el proxy del mismo origen. Envía `X-TaskFlow-Web: 1` al iniciar sesión, renovar y salir. El adaptador web entrega el token de acceso en JSON y rota la cookie `__Host-taskflow` al renovar. Los clientes sin ese encabezado conservan el contrato JSON anterior. En despliegues usa HTTPS. Para desarrollo local usa localhost con el proxy de Angular.

## Consultas con Bearer

- `GET /api/tasks/page?page=0&size=30&q=informe&priority=HIGH` devuelve `items` y `hasMore`. Se solicita una fila adicional para detectar la siguiente página. Usa `trash=true` para consultar la papelera.
- `GET /api/tasks/counters?day=2026-12-18` devuelve los totales del usuario y el desglose por prioridad, independientes de la página visible.
- `GET /api/tasks/month?day=2026-12-18` agrupa las tareas por día del mes. Una fecha ausente equivale a cero.

La web envía el día de la zona elegida por la persona en formato ISO. El caso de uso Dashboard obtiene la identidad activa desde CurrentUser y consulta el puerto DashboardReader. Desde el [bloque E](bloque-e.md), el listado, los contadores y el mes se limitan a tareas propias y proyectos accesibles. Admiten los filtros `projectId`, `unassigned` y `tag`. `JdbcDashboard` implementa los filtros y agregaciones en PostgreSQL. `JdbcPlanning` se ocupa del detalle, las subtareas y la restauración.

## Comprobación local en PowerShell

```powershell
npm.cmd run check:api
.\infrastructure\ops\Start-TaskFlow.ps1
Invoke-RestMethod https://127.0.0.1:8443/actuator/health -SkipCertificateCheck
```

La última línea se usa con el certificado local de desarrollo. Este cambio conserva el esquema existente.
