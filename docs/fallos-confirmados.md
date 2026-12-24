# TaskFlow · Fallos confirmados

- **Fecha:** 21 de diciembre de 2026
- **Versión revisada:** `a05ae88`
- **Estado:** informe histórico. Los cinco casos se corrigieron en los bloques C y D. Las pruebas de regresión están en FeaturesTest.kt.

Los cinco se reprodujeron con una prueba temporal contra PostgreSQL 17 (Testcontainers), en una copia aparte del proyecto. La suite existente pasa completa (156 de 156), así que hoy ninguna prueba los detecta.

| # | Fallo | Gravedad |
| --- | --- | --- |
| 1 | Intentos de contraseña sin límite desde una sesión iniciada | Alta |
| 2 | Un login con la contraseña vieja sobrevive al cambio de contraseña | Media |
| 3 | No se audita la reutilización de un token de renovación | Media |
| 4 | Un carácter nulo provoca un error 500 | Baja |
| 5 | Errores 400 sin explicación | Baja |

## 1. Intentos de contraseña sin límite

**Dónde:** [OperationalSecurity.kt:28](https://github.com/ODanielCcz/taskflow/blob/a05ae88/src/main/kotlin/com/danidev/taskflow/auth/infrastructure/OperationalSecurity.kt#L28) y [JdbcAccounts.kt:52](https://github.com/ODanielCcz/taskflow/blob/a05ae88/src/main/kotlin/com/danidev/taskflow/user/infrastructure/adapter/output/persistence/JdbcAccounts.kt#L52)

**Problema:** el límite de peticiones solo cubre los `POST` a `/api/auth/`. Quien robe un token de acceso puede probar contraseñas en `PUT /api/users/me/password`.

**Resultado observado:** 40 intentos fallidos dieron 40 respuestas 403. El contador del límite no cambió y la auditoría no registró nada.

**Alcance:** `DELETE /api/users/me` y `PATCH /api/users/{id}/name` también piden la contraseña actual y quedan fuera del límite. Esto se vio en el código, no se probó.

**Corrección propuesta:** limitar los intentos por cuenta en todas las operaciones que piden la contraseña actual y auditar los fallos.

## 2. Un login con la contraseña vieja sobrevive al cambio

**Dónde:** [LoginService.kt:80](https://github.com/ODanielCcz/taskflow/blob/a05ae88/src/main/kotlin/com/danidev/taskflow/auth/application/LoginService.kt#L80)

**Problema:** el login comprueba la contraseña y después abre la sesión, en dos pasos separados. Si la contraseña cambia entre ambos, la sesión nueva toma la versión de credenciales ya actualizada y queda como válida.

**Resultado observado:** al ejecutar ese orden de llamadas, el token obtenido con la contraseña vieja respondió 200 en `/api/users/me`. El token anterior al cambio sí quedó invalidado (401).

**Alcance:** la ventana es muy corta. La prueba forzó el orden de las llamadas; no se intentó con peticiones HTTP simultáneas.

**Corrección propuesta:** leer la versión de credenciales al verificar la contraseña y comprobar, al abrir la sesión, que no cambió.

## 3. La reutilización de un token de renovación no se audita

**Dónde:** [JdbcSessions.kt:127](https://github.com/ODanielCcz/taskflow/blob/a05ae88/src/main/kotlin/com/danidev/taskflow/auth/infrastructure/JdbcSessions.kt#L127)

**Problema:** usar un token de renovación ya rotado es una señal típica de robo de sesión. TaskFlow cierra la sesión, pero no deja constancia.

**Resultado observado:** la renovación se rechazó y se registraron 0 eventos nuevos.

**Relacionado:** los eventos de login tampoco guardan la cuenta afectada ([OperationalSecurity.kt:46](https://github.com/ODanielCcz/taskflow/blob/a05ae88/src/main/kotlin/com/danidev/taskflow/auth/infrastructure/OperationalSecurity.kt#L46)). Esto se vio en el código.

**Corrección propuesta:** registrar un evento, por ejemplo `REFRESH_REUSED`, con el usuario afectado, y añadir la cuenta a los eventos de login cuando se conozca.

## 4. Un carácter nulo provoca un error 500

**Dónde:** [Task.kt:71](https://github.com/ODanielCcz/taskflow/blob/a05ae88/src/main/kotlin/com/danidev/taskflow/task/domain/Task.kt#L71) y la búsqueda de `PlanningController`

**Problema:** PostgreSQL no admite el carácter nulo (`\u0000`) en texto y la API no lo rechaza antes.

**Resultado observado:** error 500 en ambos casos.

- `POST /api/tasks` con `{"title":"a\u0000b"}`
- `GET /api/tasks/search?q=a%00b`

**Corrección propuesta:** rechazar ese carácter al validar la entrada y responder 400. Conviene revisar también los demás campos de texto, como la descripción, la categoría y las etiquetas.

## 5. Errores 400 sin explicación

**Dónde:** [AccountController.kt:64](https://github.com/ODanielCcz/taskflow/blob/a05ae88/src/main/kotlin/com/danidev/taskflow/user/infrastructure/adapter/input/rest/AccountController.kt#L64) y los `ResponseStatusException` de `JdbcAccounts`

**Problema:** las operaciones de cuenta no usan el mismo formato de error que el resto de la API.

**Resultado observado:**

| Petición | Respuesta |
| --- | --- |
| Contraseña nueva demasiado corta | 400 con el cuerpo vacío |
| Código de verificación inválido | 400 genérico, sin el motivo |
| JSON mal formado en una ruta de cuenta | 400 con un mensaje que habla de tareas |

**Corrección propuesta:** devolver `ProblemDetail` con un mensaje propio en todas las rutas de cuenta.

## Orden sugerido

1. Fallos 1, 2 y 3, por ser de seguridad.
2. Fallos 4 y 5.

Cada corrección debería incluir una prueba que falle antes del cambio y pase después.
