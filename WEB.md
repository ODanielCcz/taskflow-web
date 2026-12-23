# TaskFlow Web

Usa Node 24 y Spring Boot en 127.0.0.1:8080. Desde PowerShell en esta carpeta ejecuta

```powershell
npm.cmd ci
npm.cmd start
```

Abre http://localhost:4200/login. El token de acceso queda en memoria. Al recargar una ruta protegida se renueva mediante una cookie HttpOnly y Secure. Se guarda un identificador aleatorio de sesión sin credenciales para coordinar pestañas. Usa localhost en desarrollo y HTTPS en despliegues. La recuperación y la verificación requieren que el servidor entregue el código.

## Recorrido

- Módulo 2. Explora /diseno y /diseno/hoy con datos de muestra. Los átomos de marca y controles se combinan en moléculas como PasswordField y Row, organismos como Editor y Detail y la plantilla Shell.
- Módulo 3. Sigue la operación de guardar desde Editor hasta Desk, Store y el puerto Tasks. HttpTasks adapta las peticiones al contrato REST. Spring autoriza y valida. La creación y la planificación son peticiones independientes. Si falla la segunda, revisa la tarea creada antes de repetir.
- Módulos 4 y 5. Access coordina los formularios. Session renueva el acceso y el interceptor añade la cabecera a la API. Las rutas privadas y Shell organizan la navegación.
- Módulos 6 y 7. Crea, edita, completa, elimina y restaura tareas. Selecciona una fila para gestionar subtareas. Ctrl K busca acciones y tareas. El servidor filtra y pagina de 30 en 30. Los contadores y el calendario usan consultas agregadas. La caché en memoria comparte consultas durante 15 segundos por perfil, con hasta 48 entradas e invalidación al guardar.
- Módulos 8 a 10. Estadísticas usa los contadores del servidor. En Tablero arrastra entre prioridades o usa Editar. Calendario muestra vencimientos por día local. Hoy agrupa también pendientes sin fecha y vencidas.
- Módulo 11. El avatar abre /cuenta para gestionar el perfil y las sesiones.
- Módulos 12 y 13. Ejecuta las comprobaciones siguientes. La última necesita Chrome y una API con base desechable porque crea una cuenta y tareas.

```powershell
npm.cmd run lint
node --test checks/layers.test.mjs
npm.cmd test -- --watch=false
npm.cmd run build
npx.cmd playwright test
```

## Módulo 14

El flujo de GitHub Actions verifica y construye la imagen. Para compilar localmente usa `docker build -t taskflow-web .`. Nginx requiere un servicio accesible como api:8080 en su red Docker. Configura HTTPS en el punto de entrada antes de publicar.
