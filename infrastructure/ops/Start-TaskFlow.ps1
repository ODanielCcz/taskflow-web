#requires -Version 7.2
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../..')
try {
    if (!(Test-Path '.local/stack.env')) { & ./infrastructure/ops/New-LocalStack.ps1 }
    Push-Location './backend/taskflow-api'
    try {
        if ($IsWindows) { & ./gradlew.bat bootJar } else { bash gradlew bootJar }
    } finally { Pop-Location }
    if ($LASTEXITCODE) { throw 'No se pudo compilar la API' }
    & ./infrastructure/ops/LocalStack.ps1 up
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
} finally { Pop-Location }
