# TaskFlow Web

Cliente de tareas personales y proyectos compartidos con Angular, TypeScript y Tailwind CSS. Forma parte del [monorepo de TaskFlow](../../README.md).

| Guía | Contenido |
| --- | --- |
| [Arquitectura Angular](ARQUITECTURA.md) | Funcionalidades, contratos, estado y pruebas de dependencias. |
| [Colaboración en tiempo real](../../docs/bloque-g.md) | Actualización de vistas, permisos, reconexión y pruebas con dos cuentas. |
| [Organización](ORGANIZACION.md) | Proyectos, invitaciones, roles, etiquetas e historial. |
| [Planificación](PLANIFICACION.md) | Recurrencia, avisos y cambios de fecha con ratón o teclado. |
| [Preferencias y PWA](PREFERENCIAS-PWA.md) | Ajustes de cuenta, instalación, trabajo sin red y sincronización. |

## Desarrollo

Con Node 24, JDK 21 y Docker activos, ejecuta `npm run setup` y `npm start` desde la raíz del monorepo. Abre http://127.0.0.1:4200/login. El servidor de Angular reenvía `/api/**` al puerto local definido en `TASKFLOW_API_PORT`, que por defecto es 8080.

Para trabajar solo en el frontend con una API existente, ejecuta estos comandos desde `frontend/taskflow-web`.

```bash
npm ci
npm start
```

Si el backend ya está detrás del proxy HTTPS local en 8443, usa `npm start -- --ssl --proxy-config proxy.stack.local.json` y abre la dirección HTTPS de Angular. El canal `/api/live` requiere el mismo origen, incluido el puerto. En el arranque habitual con la API HTTP de desarrollo se conserva `npm start`. En el [bloque 4.1](../../docs/fase-4-1.md) Flyway llega a V16 en la API y V3 en [Notificaciones](../../backend/taskflow-notifications/README.md). Cuando la respuesta de la API incluye `X-Trace-Id`, puedes copiarlo desde la pestaña Red del navegador para consultar Tempo. Los contratos de sesión con `X-TaskFlow-Web`, tareas y recordatorios se mantienen. La [guía web](WEB.md) detalla las pruebas y el [contrato del bloque E](../../docs/bloque-e.md) explica las operaciones de planificación.

## Docker

La imagen web compila Angular y sirve recursos estáticos en el puerto interno 8080. El proxy de entrada dirige `/api/` a Spring Boot. Para iniciar el conjunto en PowerShell 7.2 o posterior, ejecuta `./infrastructure/ops/Start-TaskFlow.ps1` desde la raíz del monorepo. Consulta [el arranque con HTTPS](../../docs/operations/bloque-d.md).

En un entorno con autoridad de certificación propia, puedes montarla solo durante la instalación de dependencias con BuildKit. Por ejemplo, desde la raíz de un sistema Debian con la autoridad ya instalada

```bash
docker build --secret id=npm_ca,src=/etc/ssl/certs/ca-certificates.crt -t taskflow-web:local frontend/taskflow-web
```

## Calidad

`npm run check:web` desde la raíz valida lint, tipos, diseño atómico, dependencias, pruebas unitarias, carga por rutas y PWA. `npm run test:e2e` crea un entorno desechable para Playwright, permisos y correo. La PWA requiere una compilación de producción y un contexto seguro como HTTPS o localhost.
