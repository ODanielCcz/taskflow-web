#requires -Version 7.2
$ErrorActionPreference = 'Stop'
$project = "taskflow-load-$([guid]::NewGuid().ToString('N'))"
function Invoke-BenchCompose {
    docker compose -p $project -f "$PSScriptRoot/../../compose.load.yaml" @args
    if ($LASTEXITCODE) { throw 'Error en el entorno de carga' }
}
$env:BENCH_KEY = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:BENCH_DB = [guid]::NewGuid().ToString()
try {
    Invoke-BenchCompose up -d --build api
    $url = 'http://' + (Invoke-BenchCompose port api 8080)
    for ($i=0; $i -lt 60; $i++) {
        try {
            if ((Invoke-RestMethod "$url/actuator/health" -TimeoutSec 3).status -eq 'UP') { break }
        } catch { if ($i -eq 59) { throw } }
        Start-Sleep 2
    }
    $login = @{email='bench@example.org'; password=[guid]::NewGuid().ToString()}
    $body = $login + @{name='Carga'}
    Invoke-RestMethod "$url/api/auth/register" -Method Post -ContentType application/json -Body ($body | ConvertTo-Json) | Out-Null
    $env:BENCH_ACCESS = (Invoke-RestMethod "$url/api/auth/login" -Method Post -ContentType application/json -Body ($login | ConvertTo-Json)).accessToken
    Get-Content "$PSScriptRoot/load/fixture.sql" -Raw | docker compose -p $project -f "$PSScriptRoot/../../compose.load.yaml" exec -T db psql -U taskflow -v ON_ERROR_STOP=1
    if ($LASTEXITCODE) { throw 'Error en los datos de prueba' }
    Invoke-BenchCompose run --rm --no-deps load
} finally {
    Invoke-BenchCompose down --rmi local
    Remove-Item Env:BENCH_ACCESS,Env:BENCH_KEY,Env:BENCH_DB -ErrorAction SilentlyContinue
}
