#requires -Version 7.2
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/StackTools.ps1"
$local = Join-Path $PSScriptRoot '../../.local'
$keys = Join-Path $local 'smtp'
$envFile = Join-Path $local 'smtp.env'
$auth = Join-Path $keys 'auth'
if (!(Test-Path (Join-Path $local 'stack.env') -PathType Leaf)) {
    throw 'Prepara primero la pila con New-LocalStack.ps1.'
}
if ((Test-Path $envFile) -xor (Test-Path $auth)) {
    throw 'Falta una credencial de Mailpit. Restaura la pareja de archivos de laboratorio.'
}
& "$PSScriptRoot/New-InternalTls.ps1" -Directory $keys -Mail
Invoke-StackCommand -Program node -Arguments @('infrastructure/ops/internal-tls.mjs', '--check-mail', $keys)
if (!(Test-Path $envFile)) {
    $password = New-TaskFlowSecret
    "TASKFLOW_LAB_SMTP_PASSWORD=$password" | Set-Content $envFile -Encoding ascii
    "taskflow-lab:$password" | Set-Content $auth -Encoding ascii
} else {
    $pair = (Get-Content $envFile -Raw).Trim()
    if ($pair -cnotmatch '^TASKFLOW_LAB_SMTP_PASSWORD=([A-Za-z0-9+/]{43}=)$' -or
        (Get-Content $auth -Raw).Trim() -cne "taskflow-lab:$($Matches[1])") {
        throw 'No coinciden las credenciales de laboratorio de Mailpit.'
    }
}
# Only the test mail server sees this key and the auth file. Both parent directories stay private.
if (!$IsWindows) {
    chmod 700 $local $keys
    if ($LASTEXITCODE) { throw 'No se pudieron proteger los directorios de Mailpit.' }
    chmod 600 $envFile
    if ($LASTEXITCODE) { throw 'No se pudo proteger la configuración de Mailpit.' }
    chmod 444 "$keys/mail.pem" "$keys/mail-key.pem" "$keys/ca.pem" $auth
    if ($LASTEXITCODE) { throw 'No se pudieron preparar los montajes privados de Mailpit.' }
}
