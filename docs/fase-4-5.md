# Bloque 4.5 · Correo autenticado

La API envía los códigos de verificación y recuperación de cuenta. Notificaciones envía los recordatorios. Ambas aplicaciones comparten la configuración de transporte y mantienen sus reglas de negocio. Así se puede comprobar la seguridad del canal una sola vez y probar por separado lo que ocurre con un código y con un recordatorio.

## Qué se protege

1. Cada aplicación comprueba la configuración al arrancar. Si se pide autenticación, exige credenciales y STARTTLS obligatorio. También comprueba la identidad del servidor y la cadena de confianza. Las contraseñas y el contenido del mensaje quedan fuera de los registros del transporte.
2. El servidor saluda por SMTP. Antes de autenticar o enviar un mensaje, el cliente negocia TLS y vuelve a preguntar por las capacidades disponibles dentro del canal cifrado. La comprobación del nombre sigue activa incluso con una autoridad de certificación privada.
3. La [comprobación previa](operations/proveedor-smtp.md) permite validar el servidor y las credenciales sin especificar remitente ni destinatario. Solo un envío autorizado permite verificar que el proveedor admita ese remitente. Un recibo `SENT` indica aceptación SMTP. Puede producirse un rebote posterior.

## Probar con el buzón privado

| Entorno | Cómo se configura | Qué comprueba |
| --- | --- | --- |
| `npm start` | Mailpit en el equipo local, sin credenciales. | Desarrollo y recorridos de navegador. |
| [Pila HTTPS](operations/bloque-d.md) y comprobación de CI | [Extensión local de Compose](../compose.smtp.yaml), con usuario, contraseña y CA propios de Mailpit. | Las dos JVM se autentican usando STARTTLS y confían en el servidor de prueba. |
| Instalación real | [Configuración de producción](operations/proveedor-smtp.md) y credenciales del proveedor. | El operador valida el proveedor y la identidad del remitente antes de habilitar los envíos. |

Desde la raíz, con PowerShell 7.2 o superior, ejecuta los comandos siguientes. Si usas los puertos predeterminados, libera antes el puerto 8025 del buzón de desarrollo.

```powershell
./infrastructure/ops/Start-TaskFlow.ps1
./infrastructure/ops/Test-LocalStack.ps1 -CheckTrace -CheckSlo
```

El preparador [New-LocalMail.ps1](../infrastructure/ops/New-LocalMail.ps1) guarda la contraseña en `.local/smtp.env` y el fichero de autenticación, el certificado de Mailpit, su clave y la CA en `.local/smtp/`. Solo Mailpit recibe la clave privada del servidor. Las aplicaciones reciben la CA pública mediante `TASKFLOW_SMTP_CA`, con una ruta absoluta de lectura local. Sin esa opción usan la confianza de su JVM. La CA del laboratorio SMTP es distinta de la interna de la API y RabbitMQ.

El certificado SMTP de laboratorio dura 90 días. Si caduca, detén la pila con `./infrastructure/ops/LocalStack.ps1 down`, guarda `.local/smtp.env` y la carpeta `.local/smtp/` juntos en otro directorio privado y vuelve a arrancar. Se generará el conjunto completo. Un conjunto parcial o incoherente causa un error. Conserva `.local/stack.env` y los volúmenes. Para volver a montar material válido sustituido durante mantenimiento usa `./infrastructure/ops/LocalStack.ps1 up -RefreshTransport`.

## Resultados de laboratorio

En una prueba con un servidor que omitía `AUTH` después de STARTTLS, la biblioteca permitía continuar con una sesión anónima. Con la autenticación activada, ambos adaptadores rechazan ahora esa sesión antes de comunicar el remitente, el destinatario o el cuerpo. Las pruebas repiten el caso con el transporte real de las dos aplicaciones.

El 24 de diciembre de 2026 el comprobador autenticó una sesión de Mailpit con STARTTLS y la cerró con el buzón vacío. Se rechazaron una contraseña errónea y una CA distinta. En la prueba completa, el registro, la verificación y el restablecimiento usaron el transporte de la API. Un recordatorio cruzó RabbitMQ y llegó una sola vez al buzón. Se comprobó el estado `SENT` con un intento y se localizaron los nueve tramos de la traza. El ensayo terminó con la revocación de sesión y la eliminación de la cuenta temporal.

Para entender los reintentos, los rechazos y las respuestas ambiguas consulta [operación de correo](operations/notificaciones-smtp.md). Antes de usar un dominio real quedan por verificar el proveedor, los registros SPF, DKIM y DMARC y los rebotes con destinatarios autorizados. El laboratorio no envía correo a Internet.
