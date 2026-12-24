#requires -Version 7.2
param([Parameter(Mandatory)][ValidateSet('up','down','status')][string]$Action, [switch]$RefreshTransport)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/StackTools.ps1"
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$envPath = Join-Path $root '.local/stack.env'
$mailPath = Join-Path $root '.local/smtp.env'
if ($Action -eq 'up') {
    & "$PSScriptRoot/New-LocalStack.ps1"
    & "$PSScriptRoot/New-LocalMail.ps1"
}
if (!(Test-Path $envPath)) { throw 'Ejecuta primero infrastructure/ops/New-LocalStack.ps1' }

$project = 'taskflow-stack'
$compose = @(
    'compose', '-p', $project, '--env-file', $envPath,
    '-f', 'compose.stack.yaml', '-f', 'compose.dbeaver.yaml', '-f', 'compose.web.yaml',
    '--profile', 'local'
)
if (Test-Path $mailPath -PathType Leaf) {
    $compose += @('--env-file', $mailPath, '-f', 'compose.smtp.yaml')
}
if ($Action -ne 'up') {
    # Compose also interpolates new secrets on ps and down for a V12 stack.
    $unused = @{
        TASKFLOW_NOTIFICATIONS_DB_PASSWORD = 'unused'
        TASKFLOW_RABBIT_PUBLISHER_PASSWORD = 'unused'
        TASKFLOW_RABBIT_CONSUMER_PASSWORD = 'unused'
        TASKFLOW_SERVICE_KEY = 'unused'
    }
    $command = if ($Action -eq 'down') { 'down' } else { 'ps' }
    Invoke-StackCommand -Arguments ($compose + $command) -Environment $unused
    return
}

if (!(Test-Path (Join-Path $root '.local/blackbox.yaml') -PathType Leaf)) {
    throw 'Falta el certificado público de la sonda HTTPS. Revisa cert.pem antes de iniciar.'
}
# The observability services read their configuration as unprivileged users.
if (!$IsWindows) {
    chmod -R a+rX "$PSScriptRoot/broker" "$PSScriptRoot/grafana" "$PSScriptRoot/dashboards" "$PSScriptRoot/prometheus.yml" "$PSScriptRoot/alerts" "$PSScriptRoot/observability"
    if ($LASTEXITCODE) { throw 'No se pudo preparar la configuración de métricas.' }
}
Invoke-StackCommand -Arguments ($compose + @('up','-d','--wait','db','notifications-db'))
Invoke-StackCommand -Program node -Arguments @('infrastructure/dev/transfer.mjs','--stack',$envPath) -Environment @{
    COMPOSE_PROJECT_NAME = $project
}
if ($RefreshTransport) {
    # Individual file bind mounts refer to the previous inode until the container is recreated.
    Invoke-StackCommand -Arguments ($compose + @('up','-d','--no-deps','--force-recreate','--wait','broker','mail'))
    Invoke-StackCommand -Arguments ($compose + @('up','-d','--build','--force-recreate','--wait','--wait-timeout','300','api','notifications','proxy'))
}
Invoke-StackCommand -Arguments ($compose + @('up','-d','--build','--wait','--wait-timeout','300'))
