# Fase 5 · Preparación de un piloto privado

La [fase 4](fase-4.md) dejó dos aplicaciones de servidor y un cliente Angular probados en laboratorio. El piloto debe comprobar cómo afectan los cambios de versión a una persona que usa TaskFlow y cuánto tiempo tardamos en recuperar el servicio ante un fallo.

| Bloque | Estado | Pregunta que debe responder |
| --- | --- | --- |
| [5.1 · Despliegue conjunto](fase-5-1.md) | Verificado en laboratorio | ¿Podemos actualizar y recuperar Angular, la API y Notificaciones como una sola versión? |
| 5.2 · Preproducción privada | Propuesto | ¿Podemos probar en una instalación aislada con dominio, DNS y certificados válidos? |
| 5.3 · Correo externo | Propuesto | ¿El proveedor autorizado acepta el remitente y cómo llegan los mensajes y rebotes? |
| 5.4 · Medición externa y alertas | Propuesto | ¿Qué interrupción percibe un usuario y quién recibe el aviso? |
| 5.5 · Recuperación fuera del servidor | Propuesto | ¿Cuánto tiempo y qué datos podríamos perder al recuperar una copia externa? |
| 5.6 · Piloto | Propuesto | ¿Qué pasa con carga y usuarios representativos durante el uso habitual y una actualización? |

El [objetivo de laboratorio del 99,9 %](operations/objetivos-servicio.md) equivale, en tiempo continuo, a 86,4 segundos de indisponibilidad al día. La sonda registra una muestra cada diez segundos. En 8 640 observaciones completas, ocho fallos todavía cumplen el objetivo y nueve ya lo incumplen. La [reversión automática del bloque 4.6](fase-4-6.md#resultados-del-ensayo-con-docker) tardó 122,6 segundos desde la orden de corte hasta la última verificación. Parte de ese tiempo corresponde a comprobaciones. Antes de comprometer una disponibilidad hay que medir el acceso desde una red externa, incluido el mantenimiento.

El bloque 5.1 se comprueba con datos temporales, imágenes locales y Mailpit. Los demás bloques son una propuesta de trabajo. No se han contratado servicios ni habilitado envíos externos.
