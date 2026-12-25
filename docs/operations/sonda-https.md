# Sonda HTTPS de TaskFlow

La [pila HTTPS](bloque-d.md) comprueba cada diez segundos que Nginx sirve la ruta de disponibilidad de la API. La petición recorre la red privada de Docker hasta `https://proxy/actuator/health`. Nginx termina TLS y consulta `/readyz` en la API. **La medición cubre la ruta interna.** Un fallo del DNS público, del cortafuegos exterior o del acceso desde Internet puede pasar inadvertido. El envío de correos se comprueba [por separado](telemetria.md).

## Consultar el resultado

En [Grafana Explore](http://127.0.0.1:3000/explore) selecciona la fuente **TaskFlow** y consulta `probe_success{job="taskflow-https"}`. Tras iniciar la pila, deja transcurrir al menos dos lecturas. La etiqueta `instance="proxy:443"` representa una sola ruta, también en producción.

| Resultado | Qué indica |
| --- | --- |
| `probe_success = 1` | El certificado es válido y corresponde al nombre esperado. La respuesta es HTTP 200 con tipo JSON y campo de primer nivel `status` igual a `UP`. |
| `probe_success = 0` | Falló la conexión, la verificación TLS o la validación de la respuesta. También fallan las redirecciones. |
| `up{job="taskflow-https"} = 0` | Prometheus intentó leer Blackbox y falló. Consume un fallo del [margen diario](objetivos-servicio.md#https). Comprueba el exportador antes de atribuir el fallo a Nginx. |
| Falta la muestra de `up` o hay `up = 1` sin `probe_success` | Se desconoce el resultado de la ruta. Disminuye la cobertura y queda pendiente la evaluación diaria. Revisa Prometheus, el trabajo `taskflow-https` y la respuesta de Blackbox. |

Para distinguir un fallo HTTP de uno anterior a la respuesta, consulta `probe_http_status_code{job="taskflow-https"}`. Un cero indica que no se obtuvo un código HTTP. Si hay un 200 y la sonda falla, comprueba el tipo de contenido y el JSON. La [configuración](../../infrastructure/ops/observability/blackbox.yaml) da cinco segundos a la petición y limita el cuerpo a 64 KB. `probe_duration_seconds` mide la duración completa de la sonda. Para consultar los días hasta el primer vencimiento de la cadena, usa esta expresión cuando haya una conexión TLS válida.

```promql
(probe_ssl_earliest_cert_expiry{job="taskflow-https"} - time()) / 86400
```

## Certificados y despliegue

- En el laboratorio, `./infrastructure/ops/New-LocalStack.ps1` genera `.local/blackbox.yaml` con el certificado público de `cert.pem`, incluso al recuperar una instalación anterior. El laboratorio usa `localhost` para SNI, la cabecera Host y la comprobación del nombre alternativo del certificado (SAN). El certificado de prueba dura 60 días. Al renovarlo conserva los demás secretos de la pila y vuelve a preparar la configuración.
- En producción, [deploy.sh](../../infrastructure/ops/deploy.sh) toma únicamente el nombre validado de `TASKFLOW_HEALTH_URL`, por ejemplo `tareas.example.org` para `https://tareas.example.org/actuator/health`. La sonda usa ese nombre para Host y TLS, conecta siempre a `proxy:443` y confía en las autoridades de la imagen. Nginx debe servir la cadena de certificados. La [comprobación del despliegue](despliegue-reversion.md) usa el cliente HTTPS de Node desde el runner para consultar la URL pública. Durante el mantenimiento la sonda puede responder aunque otras rutas sigan cerradas.
- Blackbox monta solo su configuración de lectura. La clave privada se queda en el directorio TLS de Nginx. Mantén privada la carpeta `.local` y conserva los permisos restrictivos de `key.pem` y `stack.env`.

Blackbox Exporter escucha en `127.0.0.1:9115` dentro del espacio de red de Prometheus. El puerto permanece fuera del host y del resto de los contenedores. La red interna `https-probe` conecta Prometheus con Nginx. Si necesitas recrear Prometheus, recrea ambos servicios juntos para restablecer el espacio de red compartido. En una pila local ya iniciada puedes usar el siguiente comando desde la raíz.

```sh
docker compose -p taskflow-stack --env-file .local/stack.env -f compose.stack.yaml up -d --force-recreate --wait prometheus blackbox
```

El estado saludable de Blackbox confirma que el exportador responde. Verifica de nuevo `probe_success` para confirmar la disponibilidad de la ruta HTTPS.
