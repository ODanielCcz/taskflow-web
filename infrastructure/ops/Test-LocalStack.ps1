#requires -Version 7.2
param([int]$Port = 8443, [int]$Inbox = 8025, [int]$Grafana = 3000)
$ErrorActionPreference = 'Stop'
$base = "https://127.0.0.1:$Port"
$address = "$([guid]::NewGuid())@example.org"
$password = [guid]::NewGuid().ToString()
$next = [guid]::NewGuid().ToString()
function Invoke-LocalApi($method, $route, $expected, $body, $bearer) {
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
    if ($response.Content) {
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
for ($i=0; $i -lt 60; $i++) {
    try {
        $status = Invoke-LocalApi GET actuator/health 200
        if ($status.status -eq 'UP') { break }
    } catch { if ($i -eq 59) { throw } }
    Start-Sleep -Seconds 2
}
if ($status.status -ne 'UP') { throw 'API sin disponibilidad' }
Invoke-LocalApi GET api/tasks 401 | Out-Null
Invoke-LocalApi POST api/auth/register 201 @{name='Smoke';email=$address;password=$password} | Out-Null
$login = Invoke-LocalApi POST api/auth/login 200 @{email=$address;password=$password}
Invoke-LocalApi POST api/users/me/verification 202 $null $login.accessToken
$verify = Read-LocalCode 'Verificar'
Invoke-LocalApi POST api/auth/verify 204 @{code=$verify}
$settings = Invoke-LocalApi GET api/users/me/settings 200 $null $login.accessToken
if (!$settings.verified) { throw 'Correo sin verificar' }
Invoke-LocalApi POST api/auth/recovery 202 @{email=$address}
$code = Read-LocalCode 'Restablecer'
Invoke-LocalApi POST api/auth/reset 204 @{code=$code;newPassword=$next}
Invoke-LocalApi POST api/auth/reset 400 @{code=$code;newPassword=$password} | Out-Null
Invoke-LocalApi GET api/users/me 401 $null $login.accessToken | Out-Null
$renewed = Invoke-LocalApi POST api/auth/login 200 @{email=$address;password=$next}
Invoke-LocalApi DELETE api/users/me 204 @{currentPassword=$next} $renewed.accessToken
$health = Invoke-RestMethod "http://127.0.0.1:$Grafana/api/health"
if ($health.database -ne "ok") { throw 'Grafana sin disponibilidad' }
Write-Host 'HTTPS, correo, recuperación, revocación, eliminación y Grafana correctos.'
