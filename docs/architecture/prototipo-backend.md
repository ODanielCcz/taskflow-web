# Prototipo de organización del backend antes de la fase 1

**Documento histórico · 24 de diciembre de 2026**

La [fase 1](../fase-1.md) incorporó este prototipo al monorepo. El diseño vigente se describe en [arquitectura hexagonal](monolito-hexagonal.md). Esta página conserva el diagnóstico, las razones para separar los casos de uso y las mediciones del ensayo inicial.

Mantendría un **monolito modular con arquitectura hexagonal por funcionalidad**. Un proceso de Spring Boot y una base PostgreSQL permiten que cambios relacionados, como completar una tarea y crear su siguiente ocurrencia, se confirmen en una transacción. Para aislar responsabilidades dentro de ese proceso ya tenemos paquetes de Kotlin, puertos y pruebas de arquitectura.

## Punto de partida del ensayo

El código de partida es el backend de `TaskFlow-Modular.zip`. Usa Kotlin 2.4.21, Java 21, Spring Boot 4.2.1, Spring JDBC con `JdbcTemplate`, PostgreSQL 17 y Flyway V10. La verificación con ArchUnit impide reintroducir JPA o Hibernate en las clases de producción.

| Área | Decisión que conservaría |
| --- | --- |
| `task` | Las tareas expresan las reglas de estado y recurrencia. Los servicios individuales resuelven el caso de uso con los puertos que necesitan. |
| `auth` | Autenticación y rotación de sesiones. Consume contratos de usuario y objetos del dominio, sin importar la implementación JDBC de usuarios. |
| `user` | Registro, perfil, sesiones de cuenta y preferencias. El contrato `CurrentUser` resuelve la identidad activa donde se requiere. |
| `shared` | Identidad del usuario activo, reloj y reglas básicas de correo y zona horaria. |
| `infrastructure` | Documentación HTTP y soporte de límites de peticiones. |

Al completar una tarea, `TaskController` recibe la petición. `CompleteTaskService` solicita la operación al repositorio y usa `Task.complete()` y `Task.nextOccurrence()` para calcular la transición. `JdbcTaskRepository.complete` protege la escritura conjunta. Mantendría ese recorrido unido.

## Primer cambio probado

El servicio `Organization` reunía siete operaciones de proyectos, etiquetas e historial. Para probar la paginación había que construir una sesión con capacidad de escritura y proporcionar repositorios de proyectos y etiquetas. La consulta de historial solo necesita el usuario activo y un lector de eventos.

La variante separa el código en cuatro áreas dentro de `task.application.organization`. Los contratos y los tipos de respuesta se encuentran junto a cada caso de uso.

| Área | Adaptador de entrada | Caso de uso | Persistencia |
| --- | --- | --- | --- |
| Proyectos | `ProjectController` | `Projects` | `ProjectRepository` → `JdbcProjects` |
| Etiquetas | `TagController` | `Tags` | `TagRepository` → `JdbcTagCatalog` |
| Historial | `ActivityController` | `ActivityHistory` | `ActivityReader` → `JdbcActivity` |
| Colaboración | `CollaborationController` | `Collaboration` | `CollaborationRepository` → `JdbcCollaboration` |

`OrganizationConfiguration` conecta las implementaciones. Las escrituras siguen usando `OrganizationSession` y `JdbcOrganizationTransaction` para identificar al autor y confirmar la operación. El historial resuelve la identidad al consultar y mantiene el filtro de permisos en PostgreSQL antes de paginar. Se mantienen el SQL, los contratos HTTP, las etiquetas de OpenAPI y las migraciones.

### Un ejemplo que se puede probar sin Spring

`ActivityHistoryTest` usa dos sustitutos pequeños. El primero devuelve la identidad actual y el segundo simula el lector. Al solicitar la página 3 con tamaño 2, el servicio pide al lector un desplazamiento de 6 y un límite de 3. Devuelve dos eventos y usa el tercero para saber si existe otra página. También comprueba límites de paginación y cambio de identidad.

## Recomendaciones del prototipo

1. **Conservar la separación de los catálogos.** Las pruebas del prototipo impiden que los cuatro paquetes de aplicación dependan entre sí. Otra regla comprueba los ciclos entre los paquetes principales.
2. **Cubrir todos los controladores HTTP.** Las reglas originales se basaban en el nombre del paquete `adapter.input`. Los controladores `LoginController` y `BrowserSessionController` están en `auth.infrastructure`. El prototipo añade comprobaciones por `@RestController` para detectar acceso directo a JDBC incluso fuera de esa convención. Los dos controladores actuales pasan la comprobación.
3. **Ajustar los puertos de tareas cuando toque cambiar esos flujos.** Por ejemplo, `DeleteTaskService` utiliza solo `deleteById` y hoy recibe todo `TaskRepository`. El puerto existente `TaskWriter` ya ofrece esa operación. Mantendría las operaciones que requieren bloqueo y transición atómica en un mismo límite transaccional.
4. **Revisar Spring Modulith si crecen los equipos o los límites de negocio.** Podría aportar una descripción de las interfaces públicas de cada módulo y pruebas de integración selectivas. Hoy ArchUnit permite comprobar las reglas que necesitamos sin añadir una dependencia. Un cambio a microservicios requeriría una necesidad concreta de despliegue o de escalado independiente.

## Verificación en la copia aislada

| Comprobación | Resultado |
| --- | --- |
| Pruebas de Gradle | 213 de 213 en 24 suites, sin omisiones. La entrega original tenía 204. |
| Pruebas nuevas | Cuatro de arquitectura, tres de historial y dos de catálogos. |
| Análisis estático y cobertura | Ktlint, Detekt y umbrales de JaCoCo superados. Se cubrieron 1.806 de 1.840 líneas y 450 de 538 ramas. |
| OpenAPI | Las 49 rutas y 61 operaciones, parámetros, esquemas y respuestas coinciden. Se excluyó únicamente el campo de servidores, que refleja el puerto temporal. |
| Interfaz Angular con la API real | Pasaron los cinco recorridos de Chromium, incluidos el registro, la sesión, los proyectos y el historial. |
| Persistencia | Se recreó el contenedor de PostgreSQL 17 conservando su volumen y se reinició la API. El invitado conservó el rol correcto y pudo completar una tarea. El historial identificó al autor. La salida devolvió 204 y una renovación posterior recibió 401. |

## Qué se integró

Los cuatro casos ya forman parte de la aplicación. Los controladores de sesión se trasladaron a los adaptadores de entrada. Los servicios de tareas ahora distinguen entre lectura, escritura y transiciones con bloqueo. La guía de [inicio y verificación](../../README.md) describe el flujo desde la raíz del repositorio.

Para repetir las pruebas específicas del prototipo sobre el código integrado, sitúate en `backend/taskflow-api` con JDK 21 y Docker activos.

```bash
bash gradlew test --tests '*ArchitectureTest' --tests '*CatalogServicesTest' --tests '*ActivityHistoryTest' --tests '*OrganizationApiTest'
```

## Fuentes

- La [guía oficial de Spring Boot](https://github.com/spring-projects/spring-boot/blob/main/documentation/spring-boot-docs/src/docs/antora/modules/reference/pages/using/structuring-your-code.adoc) recomienda situar la aplicación en un paquete raíz y muestra una agrupación por funcionalidad.
- Spring Modulith describe la [organización de módulos](https://github.com/spring-projects/spring-modulith/blob/main/src/docs/antora/modules/ROOT/pages/fundamentals.adoc) y la [verificación de ciclos y dependencias permitidas](https://github.com/spring-projects/spring-modulith/blob/main/src/docs/antora/modules/ROOT/pages/verification.adoc).
- Spring Framework documenta [las responsabilidades de JdbcTemplate](https://github.com/spring-projects/spring-framework/blob/main/framework-docs/modules/ROOT/pages/data-access/jdbc/core.adoc) y [el alcance de las transacciones declarativas](https://github.com/spring-projects/spring-framework/blob/main/framework-docs/modules/ROOT/pages/data-access/transaction/declarative/annotations.adoc).

El reparto de responsabilidades y el orden de los cambios son recomendaciones específicas para TaskFlow.
