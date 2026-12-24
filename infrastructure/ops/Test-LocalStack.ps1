#requires -Version 7.2
param([int]$Port = 8443, [int]$Inbox = 8025, [int]$Grafana = 3000, [switch]$CheckTrace, [switch]$CheckSlo)
$ErrorActionPreference = 'Stop'
$base = "https://127.0.0.1:$Port"
$address = "$([guid]::NewGuid())@example.org"
$password = [guid]::NewGuid().ToString()
$next = [guid]::NewGuid().ToString()
function Invoke-LocalApi($method, $route, $expected, $body, $bearer, [ref]$TraceId) {
    $argsHttp = @{
        Uri = "$base/$route"
        Method = $method
        SkipCertificateCheck = $true
        SkipHttpErrorCheck = $true
        MaximumRedirection = 0
        TimeoutSec = 10
    }
    if ($body) {
        $argsHttp.Body = ConvertTo-Json $body
        $argsHttp.ContentType = 'application/json'
    }
    if ($bearer) { $argsHttp.Headers = @{Authorization="Bearer $bearer"} }
    $response = Invoke-WebRequest @argsHttp
    if ([int]$response.StatusCode -ne $expected) { throw "$method $route HTTP $($response.StatusCode), esperado $expected" }
    if ($null -ne $TraceId) { $TraceId.Value = [string]$response.Headers['X-Trace-Id'] }
    if ($expected -lt 400 -and $response.Content) {
        $data = $response.Content
        if ($data -is [byte[]]) { $data = [Text.Encoding]::UTF8.GetString($data) }
        if ($data.Trim()) { $data | ConvertFrom-Json }
    }
}
function Read-LocalCode($subject) {
    for ($i=0; $i -lt 20; $i++) {
        $messages = Invoke-RestMethod "http://127.0.0.1:$Inbox/api/v1/messages"
        $match = $messages.messages | Where-Object { $_.To[0].Address -eq $address -and $_.Subject -like "*$subject*" } | Select-Object -First 1
        if ($match) {
            $mail = Invoke-RestMethod "http://127.0.0.1:$Inbox/api/v1/message/$($match.ID)"
            if ($mail.Text -match '[a-zA-Z0-9_-]{43}') { return $Matches[0] }
        }
        Start-Sleep -Seconds 1
    }
    throw "No llegó el mensaje a Mailpit"
}
function Test-ReminderDelivery($token) {
    $preferences = Invoke-LocalApi GET api/users/me/preferences 200 $null $token
    $preferences.emailNotifications = $true
    Invoke-LocalApi PUT api/users/me/preferences 200 $preferences $token | Out-Null
    $title = "Prueba de entrega $([guid]::NewGuid())"
    $task = Invoke-LocalApi POST api/tasks 201 @{title=$title} $token
    $at = [DateTime]::UtcNow.AddSeconds(5).ToString('yyyy-MM-ddTHH:mm:ss')
    $trace = $null
    Invoke-LocalApi PUT "api/tasks/$($task.id)/reminder" 204 @{localTime=$at; timeZone='UTC'} $token -TraceId ([ref]$trace)
    for ($i=0; $i -lt 60; $i++) {
        $reminder = Invoke-LocalApi GET api/tasks/reminders 200 $null $token | Where-Object { $_.taskId -eq $task.id }
        if ($reminder.emailStatus -eq 'FAILED') { throw 'Falló la entrega del recordatorio.' }
        if ($reminder.emailStatus -eq 'SENT') {
            $messages = Invoke-RestMethod "http://127.0.0.1:$Inbox/api/v1/messages" -TimeoutSec 5
            $sent = @($messages.messages | Where-Object {
                $_.To[0].Address -eq $address -and $_.Subject -like '*Recordatorio*'
            })
            if ($sent.Count -ne 1) { throw 'Se esperaba un único recordatorio en Mailpit.' }
            $mail = Invoke-RestMethod "http://127.0.0.1:$Inbox/api/v1/message/$($sent[0].ID)" -TimeoutSec 5
            if (!$mail.Text.Contains($title)) { throw 'El recordatorio no corresponde a la tarea de prueba.' }
            return $trace
        }
        Start-Sleep -Seconds 2
    }
    throw 'No llegó a tiempo la confirmación de entrega.'
}
for ($i=0; $i -lt 60; $i++) {
    try {
        $status = Invoke-LocalApi GET actuator/health 200
        if ($status.status -eq 'UP') { break }
    } catch { if ($i -eq 59) { throw } }
    Start-Sleep -Seconds 2
}
if ($status.status -ne 'UP') { throw 'API sin disponibilidad' }
Invoke-LocalApi GET api/tasks 401 | Out-Null
$privateRoute = "internal/v1/reminders/$([guid]::NewGuid())"
Invoke-LocalApi POST "$privateRoute/authorize" 404 | Out-Null
Invoke-LocalApi PUT "$privateRoute/receipt" 404 | Out-Null
Invoke-LocalApi POST api/auth/register 201 @{name='Smoke';email=$address;password=$password} | Out-Null
$login = Invoke-LocalApi POST api/auth/login 200 @{email=$address;password=$password}
Invoke-LocalApi POST api/users/me/verification 202 $null $login.accessToken
$verify = Read-LocalCode 'Verificar'
Invoke-LocalApi POST api/auth/verify 204 @{code=$verify}
$settings = Invoke-LocalApi GET api/users/me/settings 200 $null $login.accessToken
if (!$settings.verified) { throw 'Correo sin verificar' }
$deliveryTrace = Test-ReminderDelivery $login.accessToken
Invoke-LocalApi POST api/auth/recovery 202 @{email=$address}
$code = Read-LocalCode 'Restablecer'
Invoke-LocalApi POST api/auth/reset 204 @{code=$code;newPassword=$next}
Invoke-LocalApi POST api/auth/reset 400 @{code=$code;newPassword=$password} | Out-Null
Invoke-LocalApi GET api/users/me 401 $null $login.accessToken | Out-Null
$renewed = Invoke-LocalApi POST api/auth/login 200 @{email=$address;password=$next}
Invoke-LocalApi DELETE api/users/me 204 @{currentPassword=$next} $renewed.accessToken
$health = Invoke-RestMethod "http://127.0.0.1:$Grafana/api/health"
if ($health.database -ne "ok") { throw 'Grafana sin disponibilidad' }
if ($CheckTrace) {
    & node "$PSScriptRoot/check-trace.mjs" "$deliveryTrace" "$Grafana"
    if ($LASTEXITCODE) { throw 'No se pudo correlacionar la entrega en Grafana.' }
} elseif ($deliveryTrace) {
    Write-Host "Identificador de traza asignado al recordatorio $deliveryTrace"
}
if ($CheckSlo) {
    & node "$PSScriptRoot/check-slo.mjs" "$Grafana"
    if ($LASTEXITCODE) { throw 'No se pudieron validar las métricas de servicio.' }
}
Write-Host 'HTTPS, rutas internas, recordatorio por RabbitMQ, recuperación, revocación, eliminación y Grafana correctos.'
