# Bloque 5.1 · Despliegue conjunto de TaskFlow

En el [bloque 4.6](fase-4-6.md) los dos servicios de servidor podían volver a una versión anterior mientras el cliente Angular se publicaba por separado. El riesgo aparece si un navegador descarga una versión que espera una API distinta o si falta un recurso del sitio.

## Criterios de aceptación

- Compilar Angular una vez en la verificación web y conservar la imagen exacta que se comprueba en Nginx y con las dos aplicaciones.
- Identificar las tres imágenes de la versión mediante referencias inmutables. El despliegue sigue siendo manual desde la rama predeterminada.
- Verificar la web durante el mantenimiento, antes de admitir tráfico. Un HTML de acceso con HTTP 200 resulta insuficiente si el JavaScript principal está ausente.
- Comprobar que la recuperación usa las imágenes locales anteriores, preserva las dos bases y conserva una sesión válida de prueba. Revisar también qué sucede con un registro de la fase 4.6.

La [hoja de ruta del piloto](fase-5.md) separa el ensayo local de las validaciones con infraestructura y destinatarios externos.

## De la compilación al servidor

Cada envío a la rama predeterminada ejecuta en Linux el [ensayo con las tres imágenes y Chromium](operations/seguridad-produccion.md#qué-se-publica-al-subir-código). Se repite antes de una publicación manual. Para publicar en GHCR y desplegar en el servidor hay que solicitar expresamente esa operación.

| Etapa | Qué se conserva | Qué detiene el proceso |
| --- | --- | --- |
| [Web](../.github/workflows/web.yml) | Imagen de Nginx con la salida de `npm run check`, incluida la PWA | Falta el índice, un módulo de carga diferida, un estilo u otro recurso comprobado. El contenido servido difiere de la compilación. |
| [Integración](../.github/workflows/taskflow.yml) | La misma imagen, ambos JAR y las imágenes de las dos JVM | Difiere un identificador de imagen o falla la prueba HTTPS, una cuenta, la entrega, la traza o la integración de navegador y recuperación. |
| Publicación manual | Tres referencias de GHCR por digest, asociadas al mismo commit | Falla el ensayo de cambio y recuperación, cambia una imagen o falta un digest. |
| Servidor | Referencias, directorio de configuración, dominio, identidad e historial de las dos bases | Falta una imagen de retorno, se alteró la configuración, cambió el esquema o falla una comprobación de la candidata. |

Las acciones de GitHub usan Node.js 24. Los dos flujos fijan cada acción por su SHA completo y anotan la etiqueta para futuras actualizaciones. El ejecutor de producción debe [admitir Node.js 24](operations/despliegue-reversion.md#antes-de-actualizar).

| Acción oficial | Versión verificada | Uso |
| --- | --- | --- |
| [checkout](https://github.com/actions/checkout/tree/v7.0.1) | `v7.0.1` | Descargar el código sin dejar las credenciales en Git. |
| [setup-node](https://github.com/actions/setup-node/tree/v7.2.0) | `v7.2.0` | Preparar Node.js 24 para Angular y las pruebas. |
| [setup-java](https://github.com/actions/setup-java/tree/v6.3.0) | `v6.3.0` | Preparar Temurin 21 para Gradle y las JVM. |
| [upload-artifact](https://github.com/actions/upload-artifact/tree/v7.0.2) | `v7.0.2` | Conservar informes, JAR e imágenes probadas. |
| [download-artifact](https://github.com/actions/download-artifact/tree/v8.0.2) | `v8.0.2` | Recuperar los artefactos de la misma ejecución. |

Los artefactos `verified-web` y `verified-images` se conservan un día. El último se genera solo al pedir un despliegue manual. El trabajo `publish` es el único con permiso de escritura de paquetes. La aprobación de `production` corresponde al despliegue en el servidor, después de la publicación. En `rollback` y `recover` se usan las imágenes locales y la configuración archivada.

El [Dockerfile de publicación](../frontend/taskflow-web/Dockerfile.release) recibe únicamente la configuración estática y el directorio `dist/taskflow-web/browser`, con exclusión de los mapas de fuentes. El arranque local normal conserva su [compilación desde las fuentes](../frontend/taskflow-web/Dockerfile). El navegador usa el mismo origen HTTPS para Angular y `/api/`. La web solo se conecta a la red `edge`, carece de credenciales de servidor y mantiene el sistema de archivos de solo lectura.

## Qué protege a quien usa la aplicación

1. Antes del corte se comprueba la disponibilidad local de la versión de retorno. Se revisan los secretos, la identidad y las migraciones de las dos bases. Una modificación de la configuración archivada durante el cambio bloquea la apertura.
2. Durante la sustitución hay una ventana sin servicio. Al arrancar el proxy, las rutas de uso normal reciben 503 hasta terminar las verificaciones. Solo `/actuator/health` queda accesible para comprobar la API por HTTPS.
3. El [control interno de la web](../infrastructure/ops/release/web-health.mjs) usa la misma ruta a Angular desde un puerto de uso exclusivo del proxy. Comprueba once respuestas, que cubren `/`, `/login`, el JS y el CSS principales, el manifiesto, el service worker, la página sin conexión, sus dos scripts y los PNG de 192 y 512 píxeles. Revisa estado, longitud, tipo y contenido. Un recurso versionado ausente debe devolver 404 incluso si su nombre contiene guiones o guiones bajos.
4. El [ensayo](../infrastructure/ops/lab/release.mjs) crea una cuenta temporal mediante la API real. Inicia sesión una vez y renueva la cookie `__Host-taskflow` después de cada cambio. En cada renovación comprueba que la cookie rota, conserva sus atributos y permite consultar la misma identidad. Comprueba además que la API siga rechazando consultas sin sesión.
5. Al final se elimina la cuenta y se hace otra prueba funcional con confirmación de correo, recordatorio, Mailpit y diagnóstico en Grafana. Las imágenes, los contenedores y los volúmenes del ensayo se retiran sin tocar la instalación de desarrollo.

Los cambios de versión se comprueban mediante un cliente HTTPS que reproduce el protocolo de Angular. La opción [`--browser`](../frontend/taskflow-web/checks/release-browser.mjs) añade una segunda cuenta. Mantiene el mismo navegador abierto y guarda una tarea desde la interfaz. Tras cada operación recarga la página, comprueba la renovación de la sesión, identifica la versión en el documento y exige que la tarea siga visible en «Hoy». El navegador acepta la clave pública del certificado efímero de la prueba.

Una pestaña que conserva JavaScript anterior puede requerir una recarga para obtener nuevos módulos. La verificación de la sesión y la tarea guardada no garantiza el estado de las ediciones pendientes en cada pestaña.

## Repetir el ensayo local

Usa Linux o WSL, Node.js 24, JDK 21, PowerShell 7.2 o posterior, curl y Docker Compose v2 con soporte para `!reset` y `start_interval`. Usa Docker Engine 25 o posterior para el intervalo de arranque de la web. El motor debe ser local y tener espacio para la pila y sus sustituciones. Ten disponibles las imágenes base de la [API](../backend/taskflow-api/Dockerfile), [Notificaciones](../backend/taskflow-notifications/Dockerfile), Nginx y los servicios auxiliares de Compose o acceso para descargarlas.

```sh
npm run setup
npm run check:ops
npm run test:release
```

El último comando compila los JAR y la distribución de Angular. Si ya compilaste los tres, puedes repetir únicamente `node infrastructure/ops/lab/release.mjs`. El proyecto de Compose, las credenciales y los puertos de bucle local son temporales. El ensayo requiere varios minutos, especialmente si Docker utiliza el controlador de almacenamiento `vfs`.

Para ensayar también con Chrome ejecuta `npm run test:release -- --browser` en lugar del último comando. Si usas Chromium, define `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` con la ruta del ejecutable. Playwright se instala con las dependencias del cliente.

En el flujo de publicación, `node infrastructure/ops/lab/release.mjs --verified-images --browser` parte de las etiquetas `taskflow:local`, `taskflow-notifications:local` y `taskflow-web:local` que el mismo trabajo acaba de verificar. Comprueba sus identificadores y preserva las tres imágenes al terminar. Usa el modo normal en desarrollo para evitar ensayar por error etiquetas antiguas.

## Resultados del 25 de diciembre de 2026

Se completaron los seis casos en dos proyectos aislados. La primera columna de tiempos corresponde al ensayo por HTTPS tras compilar las tres aplicaciones. En el segundo ensayo se reutilizaron imágenes ya comprobadas y se añadió Chromium. Se usaron etiquetas locales distintas de las de desarrollo y de las de CI para preservar las instalaciones existentes. Se cotejaron los dos JAR y el cliente servido. Las imágenes suministradas al segundo ensayo conservaron sus identificadores.

| Operación | Versión activa | HTTPS | HTTPS y Chromium | Resultado comprobado |
| --- | --- | ---: | ---: | --- |
| Instalación en dos bases vacías | A | 68,4 s | 70,1 s | Registro, inicio de sesión y creación de una tarea. |
| La salud del proxy devuelve 503 | A | 118,0 s | 115,7 s | Candidata rechazada y versión anterior recuperada. |
| La API está sana, falta el JavaScript | A | 122,4 s | 120,8 s | El control web detecta un 404 antes de admitir usuarios. |
| Actualización correcta | B | 57,5 s | 59,3 s | Cambian los tres identificadores y la marca del documento. |
| Reversión manual | A | 59,5 s | 54,7 s | Coinciden las imágenes y la huella de la web inicial. |
| Cambio interrumpido después de arrancar B | A | 61,5 s | 64,3 s | Se aísla B y se recupera la última versión confirmada. |

La versión B de laboratorio utiliza los mismos JAR y una etiqueta de imagen diferente en cada servicio. La web incorpora una marca en el documento. El navegador conservó su sesión durante las cinco transiciones, comprobó cada renovación y mostró la misma tarea al recargar. Después se eliminaron las cuentas de prueba, se confirmó el envío autenticado de un recordatorio a Mailpit con su traza y se retiraron los recursos temporales.

Los tiempos van desde la orden de corte hasta el final de las comprobaciones de cada operación. En la última fila se mide desde la orden de recuperación. Son dos ejecuciones individuales con el controlador Docker `vfs`. El tiempo total incluye operaciones posteriores a la apertura y varía con la máquina. El [objetivo de disponibilidad](fase-5.md) requiere medir también desde fuera del servidor.

Se comprobó la lectura de un registro creado con el desplegador de `eb16989` y se validó su configuración con Docker Compose sin arrancar una instalación histórica. Las [pruebas permanentes](../infrastructure/ops/release-production.test.mjs) conservan la configuración adicional de 4.6 como referencia y ejercitan ambos formatos. También se validaron los dos flujos con `actionlint` y se contrastaron las cinco acciones oficiales con su etiqueta y la declaración de Node.js 24.

## Compatibilidad y límites

Los registros nuevos guardan `format: 2` y las tres referencias. Se conserva la lectura de los registros de 4.6 con su configuración original. En ese caso el servidor solo restaura la API y Notificaciones. Sigue la [guía para actualizar desde 4.6](operations/despliegue-reversion.md#actualizar-desde-el-bloque-46) antes del primer cambio. Una migración incompatible detiene la vuelta automática. La [restauración de datos](operations/copias-recuperacion.md) es un procedimiento independiente.

El laboratorio utiliza imágenes locales, un certificado privado y Mailpit. Una ejecución en GitHub, la publicación en GHCR, un servidor externo y la medición desde Internet requieren sus propias comprobaciones.
