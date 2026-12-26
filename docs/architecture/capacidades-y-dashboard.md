# Permisos, persistencia y sincronización del escritorio

## Dependencias de código

Las flechas indican qué pieza conoce el contrato de otra. API y Notificaciones tienen artefactos y bases separados.

```mermaid
flowchart LR
  subgraph Angular
    Desk --> DeskFacade
    Desk --> Organismos --> Moleculas --> Atomos
    DeskFacade --> TaskStore
    DeskFacade --> TaskCatalog
    DeskFacade --> ReminderStore
    TaskStore --> PuertosTS[Puertos de tareas]
    HttpTasks -. implementa .-> PuertosTS
  end
  subgraph API
    Rest[Controladores REST] --> Entrada[Casos de uso]
    Entrada --> Salida[TaskReader y puertos de escritura]
    Entrada --> Dominio[Task y Plan]
    JDBC -. implementa .-> Salida
    JDBC --> Politica[TaskPermissions]
    Politica --> Dominio
    JDBC --> Proyeccion[TaskProjectionMapper]
    Rest --> Respuesta[TaskResponseMapper]
  end
  HttpTasks -. HTTP .-> Rest
  JDBC --> PG[(PostgreSQL API)]
  subgraph Notificaciones
    Worker[DispatchReminders] --> Puerto[CurrentReminder]
    Cliente[ReminderHttpClient] -. implementa .-> Puerto
  end
  Cliente -. HTTP interno v1 .-> Entrega[Adaptador de entrega de la API]
```

Los organismos también pueden componer átomos directamente. Por ejemplo, `ProjectCard`, `Detail` y `TaskStats` comparten `ProgressBar`. El átomo solo recibe etiqueta, valor, total y descripción opcional.

## Secuencia de una revocación

```mermaid
sequenceDiagram
  actor P as Propietaria
  participant API
  participant DB as PostgreSQL
  participant F as DeskFacade
  participant S as Lista, selección y búsqueda
  P->>API: Cambiar EDITOR a VIEWER
  API->>DB: Modificar pertenencia y confirmar
  API-->>F: Evento de acceso
  par Catálogo
    F->>API: Consultar proyectos
    API-->>F: editTasks = false
    F->>S: Restringir filas, selección, sugerencias y deshacer
  and Datos
    F->>API: Consultar página y detalle
    API-->>S: Respuestas de tareas
  end
  F->>S: Volver a aplicar el catálogo confirmado
  Note over F,S: Un borrador diferente conserva su identidad y su foco
  S->>API: Si llega una escritura iniciada antes del cambio
  API->>DB: Bloquear tarea y consultar pertenencia vigente
  API-->>S: Rechazar la escritura si ya no hay permiso
```

Si desaparece el proyecto, se retiran sus tareas y se cierra la selección asociada. Un fallo de red al consultar el catálogo se trata como un estado desconocido. Solo se aplica el catálogo si la consulta terminó con éxito. Las búsquedas ya iniciadas conservan esa restricción hasta que se inicia una consulta distinta.

## Recorrido de una creación

```mermaid
sequenceDiagram
  participant C as TaskController
  participant U as CreateTaskService
  participant R as JdbcTaskRepository
  participant T as TaskPermissions
  participant D as PostgreSQL
  C->>U: CreateTaskCommand e Idempotency-Key
  U->>R: create(actor, proyecto, clave, construir)
  opt Hay proyecto
    R->>D: Leer propietario y archivo con FOR SHARE
    R->>D: Leer pertenencia con FOR SHARE si es colaborador
    R->>T: requireDestination(rol, archivo, moving = false)
  end
  R->>U: Construir la tarea para el propietario resuelto
  opt Hay clave
    R->>D: Reservar clave por actor y comprobar huella
  end
  alt Reintento válido
    R-->>U: Identificador anterior
  else Creación nueva
    R->>D: Registrar actor y guardar en la misma transacción
    R-->>U: Identificador nuevo
  end
  U-->>C: Identificador
```

La devolución de llamada construye la entidad desde la aplicación. La persistencia conserva los bloqueos hasta confirmar o revertir. Una misma clave con contenido diferente mantiene el conflicto, incluso cuando el usuario reintenta desde la PWA.
