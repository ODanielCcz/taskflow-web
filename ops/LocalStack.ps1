#requires -Version 7.2
param([Parameter(Mandatory)][ValidateSet('up','down','status')][string]$Action)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$envPath = Join-Path $root '.local/stack.env'
if (!(Test-Path $envPath)) { throw 'Ejecuta primero ops/New-LocalStack.ps1' }
$start = [Diagnostics.ProcessStartInfo]::new()
$start.FileName = 'docker'
$start.WorkingDirectory = $root
$start.UseShellExecute = $false
foreach ($line in Get-Content $envPath) {
    if ($line -match '^([A-Z_]+)=') { [void]$start.Environment.Remove($Matches[1]) }
}
foreach ($name in 'TASKFLOW_IMAGE','HTTPS_BIND','GRAFANA_PORT','MAIL_PORT','TLS_DIR') {
    [void]$start.Environment.Remove($name)
}
$start.ArgumentList.Add('compose')
foreach ($arg in '-p','taskflow-stack','--env-file',$envPath,'-f','compose.stack.yaml','-f','compose.dbeaver.yaml') {
    $start.ArgumentList.Add($arg)
}
if (Test-Path (Join-Path $root '../taskflow-web/Dockerfile')) {
    $start.ArgumentList.Add('-f')
    $start.ArgumentList.Add('compose.web.yaml')
}
$start.ArgumentList.Add('--profile')
$start.ArgumentList.Add('local')
switch ($Action) {
    'up' { foreach ($arg in 'up','-d','--build') { $start.ArgumentList.Add($arg) } }
    'down' { $start.ArgumentList.Add('down') }
    'status' { $start.ArgumentList.Add('ps') }
}
$process = [Diagnostics.Process]::Start($start)
$process.WaitForExit()
if ($process.ExitCode) { throw "Docker Compose terminó con código $($process.ExitCode)" }
