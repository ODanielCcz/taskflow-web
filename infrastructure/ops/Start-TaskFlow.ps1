#requires -Version 7.2
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../../backend')
try {
    if ($IsWindows) { & ./gradlew.bat bootJar } else { bash gradlew bootJar }
    if ($LASTEXITCODE) { throw 'No se pudieron compilar la API y el servicio de notificaciones.' }
} finally { Pop-Location }

& "$PSScriptRoot/LocalStack.ps1" up
for ($i=0; $i -lt 60; $i++) {
    try {
        $health = Invoke-RestMethod https://localhost:8443/actuator/health -SkipCertificateCheck -TimeoutSec 4
        $web = Invoke-WebRequest https://localhost:8443/login -SkipCertificateCheck -TimeoutSec 4
        if ($health.status -eq 'UP' -and $web.Content -match '<app-root') {
            Write-Output 'TaskFlow disponible en https://localhost:8443'
            return
        }
    } catch { if ($i -eq 59) { throw } }
    Start-Sleep 2
}
throw 'El entorno no está listo'
