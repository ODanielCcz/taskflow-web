#requires -Version 7.2
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/StackTools.ps1"
$project = "taskflow-load-$([guid]::NewGuid().ToString('N'))"
$settings = @{
    TASKFLOW_DB_PASSWORD = New-TaskFlowSecret
    TASKFLOW_NOTIFICATIONS_DB_PASSWORD = New-TaskFlowSecret
    TASKFLOW_RABBIT_PASSWORD = New-TaskFlowSecret
    TASKFLOW_SERVICE_KEY = New-TaskFlowSecret
    TASKFLOW_JWT_SECRET = New-TaskFlowSecret
    GRAFANA_PASSWORD = New-TaskFlowSecret
    TASKFLOW_MAIL_FROM = 'bench@example.org'
    SMTP_HOST = 'bench-mail'
    SMTP_PORT = '1025'
    SMTP_AUTH = 'false'
    SMTP_TLS = 'false'
}
$emptyFile = [IO.Path]::GetTempFileName()
$compose = @('compose','-p',$project,'--env-file',$emptyFile,'-f','compose.stack.yaml','-f','compose.load.yaml')
try {
    $up = @('up','-d','--build','--wait','--wait-timeout','300','api','notifications','bench-mail')
    Invoke-StackCommand -Arguments ($compose + $up) -Environment $settings
    $port = Invoke-StackCommand -Arguments ($compose + @('port','api','8080')) -Environment $settings -Capture
    if ($port -notmatch '^127\.0\.0\.1:\d+$') { throw 'El puerto de pruebas debe ser local.' }
    $url = "http://$port"
    $login = @{email='bench@example.org'; password=[guid]::NewGuid().ToString()}
    $body = $login + @{name='Carga'}
    Invoke-RestMethod "$url/api/auth/register" -Method Post -ContentType application/json -Body ($body | ConvertTo-Json) | Out-Null
    $settings.BENCH_ACCESS = (Invoke-RestMethod "$url/api/auth/login" -Method Post -ContentType application/json -Body ($login | ConvertTo-Json)).accessToken
    $sql = @('exec','-T','db','psql','-U','taskflow','-v','ON_ERROR_STOP=1')
    Invoke-StackCommand -Arguments ($compose + $sql) -Environment $settings -InputFile "$PSScriptRoot/load/fixture.sql"
    $run = @('run','--rm','-T','--no-deps','load')
    Invoke-StackCommand -Arguments ($compose + $run) -Environment $settings -InputFile "$PSScriptRoot/load/dashboard.js"
} finally {
    try {
        Invoke-StackCommand -Arguments ($compose + @('down','--volumes','--rmi','local')) -Environment $settings
    } finally { [IO.File]::Delete($emptyFile) }
}
