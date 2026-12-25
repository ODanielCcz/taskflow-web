# Fase 4 · Operación de TaskFlow

La [fase 3](fase-3.md) separó Notificaciones de la API. Esta fase comprueba si ambos servicios pueden operar juntos, cómo detectar un incidente y cómo recuperarse sin repetir correos ni perder permisos. La [memoria del proyecto](TaskFlow.md) y esta página registran el avance por bloque.

| Bloque | Estado | Qué comprobar para cerrarlo |
| --- | --- | --- |
| [4.1 · Observabilidad](fase-4-1.md) | Verificado en laboratorio | Seguir un aviso por las dos JVM, RabbitMQ y SMTP con métricas, registros y trazas. |
| [4.2 · Disponibilidad y puntualidad](fase-4-2.md) | Verificado en laboratorio | Probar el acceso por HTTPS, medir desde la hora elegida, identificar retrasos, alertar y comprobar la recuperación. |
| [4.3 · Seguridad entre servicios](fase-4-3.md) | Verificado en laboratorio | Cifrar conexiones, separar permisos y probar la rotación de credenciales sin confiar en el navegador. |
| [4.4 · Copias y recuperación](fase-4-4.md) | Verificado en laboratorio | Restaurar las dos bases y la mensajería en un entorno aislado, conciliar envíos y comprobar los datos recuperados. |
| [4.5 · Correo de producción](fase-4-5.md) | Verificado en laboratorio | Comprobar el transporte autenticado, el tratamiento de errores y la preparación del proveedor con un servidor de laboratorio. |
| [4.6 · Despliegue y reversión](fase-4-6.md) | Verificado en laboratorio | Desplegar versiones identificables de ambos servicios y ensayar la vuelta a una versión compatible tras un fallo. |

Cada bloque tiene una comprobación independiente. Las pruebas usan datos desechables, buzones locales y claves de laboratorio. Elegir un dominio, conectar un proveedor real, avisar a una guardia o cambiar una instalación pública requiere configuración y autorización específicas. Un ensayo local no acredita disponibilidad pública, recepción en una bandeja externa ni tolerancia a la pérdida de una región.

## Qué comprobar antes de abrir el servicio a usuarios

La medición de puntualidad, el diagnóstico de interrupciones y la vuelta a una versión anterior ya se ensayaron con tráfico controlado. El paso siguiente es acordar el tiempo de recuperación y la pérdida de datos admisible, medir la disponibilidad desde una red externa y repetir el ejercicio con una copia representativa. Antes de enviar correos, elige un dominio y un proveedor autorizados y verifica remitente, entrega y rebotes. Consulta el [procedimiento de despliegue](operations/despliegue-reversion.md) para la ventana de mantenimiento y los controles del servidor.

La [fase 5](fase-5.md) organiza esos pasos. El [primer bloque](fase-5-1.md) incorpora la web al despliegue y a las pruebas de recuperación de la API y Notificaciones.
