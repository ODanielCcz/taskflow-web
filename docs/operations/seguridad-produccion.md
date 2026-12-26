# Seguridad y preparación para producción

**Revisión del 26 de diciembre de 2026 · Angular, API, Notificaciones y Docker Compose**

## Decisión de salida

La versión se puede ensayar con usuarios ficticios y las dos bases temporales. La autorización para abrir un dominio real depende de las comprobaciones del [entorno de destino](#antes-de-admitir-usuarios-reales). Conserva el resultado del flujo de GitHub correspondiente al mismo commit que pretendes desplegar.

Esta revisión cubre controles defensivos, configuración y pruebas funcionales de la entrega. El laboratorio utiliza certificados propios, direcciones locales y Mailpit. Quedan fuera una prueba de penetración, la certificación de dependencias y la validación del servidor público.

| Componente | Decisión | Verificación repetible |
| --- | --- | --- |
| Angular y PWA | Ejecutar scripts del origen de TaskFlow y renovar el contenido público sin borrar borradores. | HTML de producción, navegación en Chromium, instalación y actualización de caché. |
| Sesión | Conservar el token de acceso en memoria y usar la cookie de renovación en el flujo web. | Registro, inicio, renovación, rechazo por origen, revocación y cambio de cuenta. |
| API y Notificaciones | Aplicar el mismo perfil de errores y exponer un estado mínimo de disponibilidad. | Configuración en cada JVM y consulta HTTPS de salud. |
| Proxy | Emitir cabeceras uniformes y registrar el área de la petición sin su URL. | Páginas, activos, errores, mantenimiento, reapertura del tráfico y conexión WSS. |
| Operación | Aislar bases, probar los artefactos de entrega y separar despliegue de recuperación. | Configuración de Compose, ensayo con imágenes verificadas y restauración de las dos bases. |

## 1. Qué ocurre al iniciar sesión

1. El navegador pide `/login` al [proxy HTTPS](../../infrastructure/ops/nginx.conf). La [ruta web](../../infrastructure/ops/web.conf) elimina las cabeceras de autenticación antes de entregar la petición al servidor de archivos.
2. El [servidor de Angular](../../frontend/taskflow-web/nginx.conf) entrega el HTML y la política de seguridad de contenido (CSP). La página descarga los scripts desde el mismo origen. Una navegación a `/hoy` obtiene el mismo documento y Angular decide qué componente mostrar.
3. Angular envía la petición de autenticación a `/api/auth/`, en el mismo origen. El proxy la entrega por HTTPS a la API con una cadena de confianza local. El [filtro HTTP](../../backend/taskflow-api/src/main/kotlin/com/danidev/taskflow/auth/infrastructure/adapter/input/rest/OperationalSecurity.kt) marca las respuestas de autenticación con `Cache-Control: no-store` y distingue las cabeceras que intervienen en la decisión mediante `Vary`.
4. En el flujo de navegador, la API entrega la cookie `__Host-taskflow` con `Secure`, `HttpOnly`, `SameSite=Strict` y `Path=/`. Al renovar la sesión, la cookie cambia. La [prueba de integración](../../backend/taskflow-api/src/test/kotlin/com/danidev/taskflow/integration/FeaturesTest.kt) confirma que un rechazo deja disponible la renovación válida y que la sesión revocada deja de funcionar.
5. El tablero abre `/api/live` desde ese mismo origen. El [ensayo de Chromium](../../frontend/taskflow-web/checks/release-browser.mjs) espera una confirmación del servidor por WSS, crea una tarea, comprueba la recarga y vuelve a identificar la sesión. Una página que solo devuelve HTML con estado 200 todavía puede fallar en estos pasos.

### El origen del navegador

Un origen incluye esquema, host y puerto. Abrir Angular y llamar a la API mediante un único dominio evita compartir la cookie entre orígenes. Durante el desarrollo, el proxy de Angular mantiene esta disposición para el navegador.

| Petición web con `X-TaskFlow-Web: 1` | Decisión del filtro |
| --- | --- |
| `Sec-Fetch-Site: same-origin` | Continúa hacia la validación de la sesión. |
| `same-site`, `cross-site`, `none` u otro valor presente | Devuelve 403 antes de renovar la cookie. |
| Cabecera `Sec-Fetch-Site` ausente | Mantiene la compatibilidad con clientes sin Fetch Metadata. Se siguen exigiendo las credenciales del flujo elegido. |

La cabecera de contexto complementa las credenciales de sesión. El flujo JSON de clientes ajenos al navegador conserva su contrato. Si se separa la API del dominio web, revisa el flujo completo antes de habilitar ese cambio. Consulta [Fetch Metadata y cabeceras personalizadas de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) y [gestión de sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## 2. Qué guarda el navegador

La [compilación Angular](../../frontend/taskflow-web/angular.json) desactiva `inlineCritical` para servir el HTML sin manejadores JavaScript en línea. El navegador obtiene el CSS en un archivo separado. Esto puede modificar el tiempo hasta el primer pintado. Mídelo con la red y los dispositivos del piloto.

La CSP restringe los scripts al propio origen y bloquea manejadores en atributos HTML, objetos incrustados y marcos externos. Los estilos admiten todavía `'unsafe-inline'` porque los componentes insertan estilos durante la ejecución. Si se adopta un nonce para estilos, el servidor deberá generar y propagar un valor nuevo por documento. Valida también WSS en cada navegador admitido. La interpretación de `connect-src 'self'` para WebSocket varía entre navegadores. Consulta la [guía de Angular](https://angular.dev/best-practices/security) y la [referencia de connect-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src).

| Recurso | Política de entrega |
| --- | --- |
| HTML de la aplicación, manifiesto y archivos públicos sin versión | Revalidar para evitar mezclar versiones. |
| JavaScript y CSS con huella en el nombre | Caché de un año con `immutable`. Si un archivo falta, responder 404. |
| Página sin red, dos módulos, manifiesto y dos iconos | El [service worker](../../frontend/taskflow-web/public/sw.js) gestiona estos seis recursos en `taskflow-offline-v4`. |
| Peticiones de la API | Pasan a la red. La caché pública de la PWA queda reservada a los recursos anteriores. |
| Títulos de borradores locales | El [almacenamiento de borradores](../../frontend/taskflow-web/src/pwa/drafts.js) los vincula a una cuenta y una sesión del navegador. |

La actualización de v3 a v4 sustituye los documentos sin conexión para que reciban las cabeceras nuevas. La prueba conserva el identificador original de un borrador pendiente. Un borrador puede contener información privada y permanece en el perfil del navegador mientras está pendiente. En equipos compartidos, sincroniza o descarta los borradores y cierra la sesión al terminar. Consulta [preferencias y uso sin conexión](../../frontend/taskflow-web/PREFERENCIAS-PWA.md).

## 3. Qué llega al servidor y a los registros

El proxy establece las cabeceras de reenvío que interpreta Spring tanto en HTTP como en la apertura del WebSocket. La API solo debe recibir tráfico de clientes a través de este límite de confianza. Si añades un balanceador, verifica de nuevo qué dirección se usa para los límites de frecuencia y qué origen conserva el puerto externo. Consulta la [documentación de Spring](https://docs.spring.io/spring-framework/reference/web/webmvc/filters.html).

El [perfil común de producción](../../backend/transport/resources/taskflow-production.yaml) configura el puerto de gestión interno `9091`, excluye detalles y componentes del estado de salud, desactiva las cargas multipart y limita la información generada por el manejador de errores de Spring. Los errores funcionales definidos por la aplicación conservan su contrato. La [prueba común de configuración](../../backend/test-support/kotlin/com/danidev/taskflow/testing/ProductionSettingsTest.kt) se ejecuta en los dos servicios.

Por ejemplo, con la API y su PostgreSQL disponibles, `GET /actuator/health` devuelve `{"status":"UP"}`. El proxy consulta `/readyz` de la API. Este resultado sirve para decidir si acepta peticiones. Comprueba por separado el servicio de Notificaciones, la entrega SMTP y las [alertas del sistema](metricas-alertas.md). Los detalles de administración y Prometheus permanecen en las redes internas. Consulta la [referencia de Actuator](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html).

El acceso web queda registrado una vez en el proxy. Un ejemplo sintético de su formato es el siguiente.

```text
2026-12-26T03:25:00+00:00 GET web 200 626 0.004
```

Se conservan fecha, método, área, estado, bytes enviados y duración en segundos. El registro de acceso omite la URL, los parámetros de búsqueda, la dirección IP, las cookies y el encabezado de autorización. El registro de errores de Nginx, los eventos de las JVM y las trazas son canales distintos. Restringe su consulta, revisa sus políticas de retención y evita publicar volcados. Consulta la [guía de registro de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) y el [formato de registro de Nginx](https://nginx.org/en/docs/http/ngx_http_log_module.html).

## 4. Cómo se protege una entrega

### Cabeceras y HTTPS

[Nginx](https://nginx.org/en/docs/http/ngx_http_headers_module.html) aplica las cabeceras de seguridad a éxitos y errores con `always`. En la imagen 1.28, una sección que declare sus propios `add_header` puede perder los definidos en el nivel superior. Por eso el servidor estático elige la política de caché mediante una variable y emite las cabeceras comunes en el bloque del servidor.

En el proxy público, `nosniff` fija el uso de los tipos declarados, `DENY` impide incrustar la interfaz en un marco y `no-referrer` evita enviar la ruta de origen al navegar. La política de permisos deshabilita cámara, micrófono, geolocalización y pagos. Consulta la [guía de cabeceras de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html).

La [configuración de entrega](../../infrastructure/ops/release/maintenance.conf) añade `Strict-Transport-Security: max-age=31536000` al sitio HTTPS. **El navegador puede exigir HTTPS para ese nombre durante un año desde la última respuesta válida**, incluso después de volver a una versión anterior. Usa un dominio con renovación de certificados probada. La política del proxy limita el alcance al host actual y omite `includeSubDomains` y `preload`. La prueba con una dirección IP local comprueba el valor de la cabecera. Su aplicación en un nombre real requiere una prueba sobre el dominio. Consulta [HSTS en MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Strict-Transport-Security).

### Procesos, puertos y datos

La [pila](../../compose.stack.yaml) y el [validador previo](../../infrastructure/ops/validate-production.mjs) establecen estos límites para una nueva entrega.

- **Entrada.** El proxy recibe HTTPS en 443 dentro del contenedor. Grafana se publica en la interfaz de bucle local. Las bases, RabbitMQ, las JVM y las métricas permanecen en redes privadas. El archivo de desarrollo para DBeaver se mantiene fuera de la composición de producción.
- **Procesos.** Las aplicaciones Java usan un usuario sin privilegios, eliminan las capacidades Linux y disponen de un directorio temporal. Angular y el proxy tienen el sistema de archivos raíz de solo lectura. Estos servicios impiden que sus procesos adquieran privilegios adicionales. Consulta la [referencia de Docker Compose](https://docs.docker.com/reference/compose-file/services/).
- **Datos.** Cada PostgreSQL comparte su red con un único servicio. La API conserva la clave que firma el JWT. Notificaciones recibe las credenciales que necesita para consumir eventos y consultar a la API. [RabbitMQ](seguridad-rabbitmq.md) tiene cuentas distintas para publicar y consumir.
- **Recuperación.** El registro de una versión confirmada conserva la identidad de su esquema. El validador admite la configuración anterior de los directorios temporales y las capacidades al recuperar una versión previamente confirmada. Una candidata nueva debe cumplir las condiciones actuales.

### Por qué importa ensayar una reapertura

Con el proxy de solo lectura, Nginx necesita escribir sus archivos de ejecución en un espacio temporal. En la imagen probada, `/var/run` es un enlace a `/run`. Un montaje temporal sobre ese enlace llegó a ocultar `/run/taskflow-traffic/verified` durante el ensayo. La API respondía `UP` y el acceso web seguía en mantenimiento.

El montaje actual usa directamente `/run`. La [prueba de Compose](../../infrastructure/ops/stack.test.mjs) verifica esta decisión. El [ensayo HTTPS](../../infrastructure/ops/lab/release-probe.mjs) comprueba que el cierre afecte al sitio, sus archivos y la API, y que la versión abierta pueda servir la aplicación. En la prueba local, la secuencia sobre `/login` fue **503 → 200 → 503** al cerrar, abrir y volver a cerrar. Nunca se debe marcar manualmente una versión como verificada para resolver un 503.

### Qué se publica al subir código

El [flujo de GitHub](../../.github/workflows/taskflow.yml) ejecuta el ensayo de actualización, fallos controlados y reversión en un entorno Linux temporal al recibir un `push` en la rama predeterminada y antes de publicar una entrega manual. Usa las tres imágenes comprobadas. Esto añade tiempo de integración en la rama principal.

La publicación de las tres imágenes de la versión y su instalación requieren elegir un despliegue manual. Los caminos de recuperación usan las imágenes archivadas. El [procedimiento de despliegue](despliegue-reversion.md) describe quién autoriza cada paso y qué se conserva.

La [configuración del Wrapper](../../backend/gradle/wrapper/gradle-wrapper.properties) fija la suma de la distribución binaria de Gradle 9.9.4. Se comprobó también el JAR de arranque contra las [sumas oficiales](https://gradle.org/release-checksums/). Al actualizar Gradle revisa ambos valores. El Wrapper comprueba la distribución durante una [descarga nueva](https://docs.gradle.org/current/userguide/gradle_wrapper.html#sec:verification), de modo que la caché previa y los demás artefactos necesitan controles independientes.

## 5. Cómo repetir las pruebas

Desde la raíz del monorepo, con las [herramientas del proyecto](../../README.md) y Docker disponibles, ejecuta en PowerShell los pasos siguientes. `setup` instala las dependencias del frontend desde su archivo de bloqueo. Se puede omitir si la instalación ya corresponde a esa versión.

```powershell
npm.cmd run setup
npm.cmd test
```

La comprobación general ejecuta el análisis y las pruebas de ambos servicios, reglas de arquitectura, validación de Compose, pruebas de Angular y de la PWA, integración con Chromium y recuperación tras interrupciones. En Windows los casos que requieren el entorno de archivos de Linux se ejecutan en GitHub. Para repetir solo el control de configuración, usa `npm.cmd run check:ops`.

En un entorno Linux de ensayo con Docker local por socket Unix, PowerShell 7, Node.js 24, Java 21 y Chrome, los siguientes comandos permiten repetir los ensayos más largos. Utiliza el entorno de laboratorio descrito en la [fase 5.1](../fase-5-1.md).

```powershell
npm run test:release -- --browser
npm run test:restore
```

El primero verifica una actualización y una reversión con el navegador abierto. El segundo mide la [recuperación de las bases](copias-recuperacion.md) con registros temporales. Guarda por separado el resultado y la duración de la restauración de una copia representativa del entorno destino.

## Antes de admitir usuarios reales

| Prioridad | Evidencia que debes obtener en el entorno de destino | Criterio para continuar |
| --- | --- | --- |
| Antes de desplegar | Dominio, HTTPS y renovación de certificados | El navegador confía en la cadena, funciona el WebSocket desde el dominio y la renovación se ensayó antes de activar HSTS. |
| Antes de desplegar | Secretos y acceso al servidor | Valores exclusivos fuera de Git, permisos privados, identidades separadas, acceso restringido a Docker y aprobación del [entorno de GitHub](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments). |
| Antes de desplegar | Migraciones y retorno | Copia restaurable de ambas bases, ventana aprobada y ensayo de [V19](despliegue-reversion.md#antes-de-actualizar-a-v19). El índice normal de [PostgreSQL](https://www.postgresql.org/docs/17/sql-createindex.html) bloquea escrituras sobre la tabla mientras se crea. Si cambia el esquema, sigue el procedimiento de recuperación. |
| Antes de desplegar | Artefactos y permisos | El mismo commit pasó las comprobaciones de GitHub, las referencias de las aplicaciones son inmutables y se revisaron las imágenes base y dependencias de esa entrega. |
| Antes del piloto | Entrega de correo | El [proveedor SMTP](proveedor-smtp.md) acepta el remitente, valida TLS y entrega un mensaje a un buzón autorizado. El ensayo con Mailpit cubre solo la integración local. |
| Antes del piloto | Operación diaria | Llegan las [alertas](metricas-alertas.md), hay una persona responsable de responderlas y se definieron acceso, conservación de registros y [objetivos de servicio](objetivos-servicio.md). |
| Antes del piloto | Navegadores y datos | Registro, inicio, renovación, cierre, permisos de proyectos, funcionamiento sin red y reintento de un borrador se probaron con las cuentas y navegadores previstos. |

El despliegue actual utiliza un servidor. Planifica el tiempo sin servicio y el procedimiento de recuperación con esa limitación. Registra el commit, la fecha, el resultado y quién tomó la decisión. Evita adjuntar a esa evidencia credenciales, cabeceras de sesión, archivos de entorno o volcados de las bases.
