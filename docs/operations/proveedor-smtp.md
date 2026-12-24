# Preparar el proveedor SMTP

TaskFlow usa correo transaccional para verificar cuentas, recuperar contraseñas y enviar recordatorios. Verifica la configuración antes del despliegue. La entrega en destino requiere una prueba autorizada aparte.

## Configuración de producción

Usa un archivo privado de entorno, fuera del repositorio y con permisos 0600 en Unix. Completa los siete valores con los datos de un servidor de envío autorizado.

| Variable | Valor esperado |
| --- | --- |
| `SMTP_HOST` | Nombre DNS del servicio que cubre su certificado. Si usas una IP, debe figurar en el certificado como IP. |
| `SMTP_PORT` | Puerto decimal de STARTTLS, normalmente `587`. El puerto `465` usa TLS implícito y queda fuera de este flujo. |
| `SMTP_TLS` y `SMTP_AUTH` | Ambas con el valor literal `true`. |
| `SMTP_USER` y `SMTP_PASSWORD` | Credenciales SMTP dedicadas al entorno, con permiso de envío y sin privilegios de administración. |
| `TASKFLOW_MAIL_FROM` | Una dirección ASCII del dominio verificado, sin nombre visible ni lista de destinatarios. |

Usa valores literales. La herramienta lee el archivo con `parseEnv` de Node, sin ejecutar instrucciones, expandir referencias a otras variables ni completar los campos desde el entorno del proceso. Evita definiciones duplicadas. Protege con comillas simples los valores que contengan espacios, `#` o `$`, de modo que Compose y la comprobación lean el mismo secreto.

La pila de producción usa el almacén de confianza predeterminado de las JVM. El parámetro `--ca-file` solo afecta a la comprobación de Node. Una CA privada requiere configurar la confianza de cada aplicación por separado. La [pila de laboratorio](../fase-4-5.md) monta su CA y configura `TASKFLOW_SMTP_CA` en ambas JVM con `compose.smtp.yaml`. Mantén esa extensión y las claves del buzón fuera de producción.

## Comprobar la sesión sin enviar correo

La función `validateSmtpConfig` del [comprobador](../../infrastructure/ops/smtp-check.mjs) valida los siete campos sin conexión de red. La siguiente comprobación adicional es **opcional y abre una sesión real** con el servidor indicado en el archivo. Ejecútala solo contra un destino de confianza y desde una red habilitada para ese servicio.

```sh
node infrastructure/ops/smtp-check.mjs --env-file /etc/taskflow/production.env
```

La herramienta lee el saludo, envía `EHLO`, exige `STARTTLS` y verifica la cadena y el nombre del servidor con TLS 1.2 o superior. Vuelve a solicitar las capacidades con `EHLO` antes de autenticar mediante `PLAIN` o `LOGIN`. Una autenticación correcta termina con `QUIT`. Nunca envía `MAIL FROM`, `RCPT TO` ni `DATA`. Las credenciales y las respuestas del proveedor se excluyen de la salida.

- El código de salida `0` confirma la sesión. El código `1` señala una configuración inválida o una fase fallida. El tiempo máximo predeterminado es de diez segundos para la sesión completa. Puedes ajustarlo con `--timeout-ms` entre 1 y 120000.
- En un laboratorio con CA propia, añade `--ca-file ruta/a/ca.pem`. Solo se confía en esa CA para esta conexión. Los almacenes globales de Node y de las JVM permanecen intactos. Mantén activada la verificación de nombre.
- Si falla la conexión, revisa las reglas de salida, el puerto y la disponibilidad de STARTTLS. Para errores TLS comprueba la vigencia, los nombres alternativos y los certificados intermedios. Ante un fallo de autenticación revisa la cuenta, el mecanismo autorizado y los posibles bloqueos antes de repetir la prueba. Evita habilitar trazas de protocolo o imprimir la configuración expandida.
- Para probar el comprobador sin proveedor, ejecuta `node --test infrastructure/ops/smtp-check.test.mjs` con Node 24 y PowerShell 7.2 o posterior. El ensayo utiliza un servidor en la interfaz local y certificados temporales.

## Remitente y reputación

1. Verifica en el proveedor el dominio y la dirección de `TASKFLOW_MAIL_FROM`. Confirma la autorización de la cuenta SMTP para usarlos y comprueba las restricciones de destinatarios del modo de pruebas del proveedor.
2. **SPF.** Autoriza al proveedor en el registro TXT del dominio del remitente del sobre. Integra las autorizaciones en un único registro SPF y revisa el límite de consultas DNS. Comprueba el dominio efectivo de `Return-Path`.
3. **DKIM.** Publica los selectores que entregue el proveedor, activa la firma y prepara su rotación. Comprueba el valor de `d=` en un mensaje de prueba y su alineación con el dominio visible de `From`.
4. **DMARC.** Publica el registro de `_dmarc` y revisa los informes agregados en un buzón protegido. DMARC requiere que SPF o DKIM pase y esté alineado con el dominio visible. Comprueba todos los emisores legítimos antes de endurecer una política de observación. Respeta las políticas de rechazo ya vigentes.

## Prueba real autorizada

Reserva un buzón controlado y consentimiento para la prueba. Registra el entorno, la ventana y el responsable. Usa datos sintéticos y el menor volumen posible. La comprobación de sesión deja pendientes la autorización del remitente, la aceptación del mensaje y su llegada al buzón.

1. Confirma que hay cuota y que el destinatario está permitido. Verifica la sesión desde el entorno de despliegue.
2. Con autorización de envío, usa una cuenta de ensayo para verificar el flujo de la API y programa un único recordatorio para comprobar Notificaciones. Evita compartir códigos, enlaces, direcciones o cuerpos.
3. Comprueba la aceptación del proveedor, la llegada de cada mensaje, la carpeta de correo no deseado y la ausencia de duplicados. En `Authentication-Results`, revisa SPF, DKIM y DMARC. Comprueba también el remitente visible y el dominio de retorno.
4. Si falla la prueba, pausa el aumento de tráfico. Conserva solo el resultado, la hora y las referencias operativas imprescindibles. Corrige la causa y revisa el estado de la entrega antes de autorizar otro intento.

## Límites, rebotes y resultados inciertos

Revisa los límites por segundo y por día, las conexiones simultáneas y la cuota compartida por las dos aplicaciones. Reserva capacidad para códigos de acceso y recuperación. Ante respuestas temporales o saturación, ajusta el ritmo y deja los reintentos de recordatorios al mecanismo de la cola.

Supervisa rebotes y quejas en el panel del proveedor. Mantén una lista de supresión para rebotes permanentes y quejas. Revisa los rebotes transitorios antes de volver a contactar al destinatario. La aceptación SMTP puede ir seguida de un rebote. Define responsables, alertas y plazos de retención de estos datos.

Para una entrega `UNKNOWN` consulta el [procedimiento de conciliación](notificaciones-smtp.md#investigación-de-incidencias). Busca el `Message-ID` con formato `<UUID-del-recordatorio@taskflow.local>` y la hora del intento en el proveedor. Un identificador estable facilita la investigación, pero SMTP admite duplicados. Si falta evidencia, mantén la entrega en revisión. Evita devolverla a `PENDING`, borrar registros o reenviar automáticamente. Documenta la conclusión y confirma que el aviso sigue vigente antes de valorar un nuevo envío autorizado.
