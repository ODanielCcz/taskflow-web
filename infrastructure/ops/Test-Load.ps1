#requires -Version 7.2
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/StackTools.ps1"
$project = "taskflow-load-$([guid]::NewGuid().ToString('N'))"
$settings = @{
    TASKFLOW_DB_PASSWORD = New-TaskFlowSecret
    TASKFLOW_NOTIFICATIONS_DB_PASSWORD = New-TaskFlowSecret
    TASKFLOW_RABBIT_PUBLISHER_PASSWORD = New-TaskFlowSecret
    TASKFLOW_RABBIT_CONSUMER_PASSWORD = New-TaskFlowSecret
    TASKFLOW_SERVICE_KEY = New-TaskFlowSecret
    TASKFLOW_JWT_SECRET = New-TaskFlowSecret
    GRAFANA_PASSWORD = New-TaskFlowSecret
    TASKFLOW_MAIL_FROM = 'bench@example.org'
    SMTP_HOST = 'bench-mail'
    SMTP_PORT = '1025'
    SMTP_AUTH = 'false'
    SMTP_TLS = 'false'
}
$folder = Join-Path ([IO.Path]::GetTempPath()) $project
$source = Join-Path $folder 'internal'
$settings.TASKFLOW_SECURITY_DIR = Join-Path $folder 'security'
$emptyFile = [IO.Path]::GetTempFileName()
$compose = @('compose','-p',$project,'--env-file',$emptyFile,'-f','compose.stack.yaml','-f','compose.load.yaml')
try {
    & "$PSScriptRoot/New-InternalTls.ps1" -Directory $source
    Invoke-StackCommand -Program node -Environment $settings -Arguments @(
        'infrastructure/ops/internal-tls.mjs','--load',$source,$settings.TASKFLOW_SECURITY_DIR
    )
    if (!$IsWindows) {
        chmod a+r "$PSScriptRoot/broker/99-taskflow.conf" "$PSScriptRoot/broker/enabled_plugins"
        if ($LASTEXITCODE) { throw 'No se pudo preparar la configuración de RabbitMQ.' }
    }
    $up = @('up','-d','--build','--wait','--wait-timeout','300','api','notifications','bench-mail')
    Invoke-StackCommand -Arguments ($compose + $up) -Environment $settings
    $port = Invoke-StackCommand -Arguments ($compose + @('port','api','8080')) -Environment $settings -Capture
    if ($port -notmatch '^127\.0\.0\.1:\d+$') { throw 'El puerto de pruebas debe ser local.' }
    $settings.BENCH_ACCESS = Invoke-StackCommand -Program node -Capture -Arguments @(
        'infrastructure/ops/load/session.mjs', $port, $settings.TASKFLOW_SECURITY_DIR
    )
    $sql = @('exec','-T','db','psql','-U','taskflow','-v','ON_ERROR_STOP=1')
    Invoke-StackCommand -Arguments ($compose + $sql) -Environment $settings -InputFile "$PSScriptRoot/load/fixture.sql"
    $run = @('run','--rm','-T','--no-deps','load')
    Invoke-StackCommand -Arguments ($compose + $run) -Environment $settings -InputFile "$PSScriptRoot/load/dashboard.js"
} finally {
    try {
        Invoke-StackCommand -Arguments ($compose + @('down','--volumes','--rmi','local')) -Environment $settings
    } finally {
        [IO.File]::Delete($emptyFile)
        if (Test-Path -LiteralPath $folder) { Remove-Item -LiteralPath $folder -Recurse -Force }
    }
}
