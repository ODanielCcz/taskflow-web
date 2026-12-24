#requires -Version 7.2
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/StackTools.ps1"
$root = Join-Path $PSScriptRoot '../..'
$folder = Join-Path $root '.local'
$tls = Join-Path $folder 'tls'
$config = Join-Path $folder 'stack.env'
$serviceKeys = @('TASKFLOW_NOTIFICATIONS_DB_PASSWORD', 'TASKFLOW_SERVICE_KEY')
$brokerKeys = @('TASKFLOW_RABBIT_PUBLISHER_PASSWORD', 'TASKFLOW_RABBIT_CONSUMER_PASSWORD')
$required = $serviceKeys + $brokerKeys

function Initialize-LocalTransport {
    Write-LocalProbeConfig
    $internal = Join-Path $folder 'internal'
    $runtime = Join-Path $folder 'security'
    & "$PSScriptRoot/New-InternalTls.ps1" -Directory $internal
    Invoke-StackCommand -Program node -Arguments @(
        'infrastructure/ops/internal-tls.mjs','--local',$internal,$runtime
    )
    if (!$IsWindows) {
        chmod a+r "$PSScriptRoot/broker/99-taskflow.conf" "$PSScriptRoot/broker/enabled_plugins"
        if ($LASTEXITCODE) { throw 'No se pudo preparar la configuración de RabbitMQ.' }
    }
}

function Write-LocalProbeConfig {
    $certificatePath = Join-Path $tls 'cert.pem'
    if (!(Test-Path $certificatePath -PathType Leaf)) { return }
    # Export only the leaf certificate, even if the restored PEM contains a private key.
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new($certificatePath)
    try { $public = $certificate.ExportCertificatePem() | ConvertTo-Json -Compress }
    finally { $certificate.Dispose() }
    $template = Get-Content "$PSScriptRoot/observability/blackbox.yaml" -Raw
    $probe = Join-Path $folder 'blackbox.yaml'
    $template.Replace('ca: ""', "ca: $public") | Set-Content $probe -Encoding utf8 -NoNewline
    if (!$IsWindows) {
        chmod 644 $probe
        if ($LASTEXITCODE) { throw 'No se pudo preparar la configuración de la sonda HTTPS.' }
    }
}

if (Test-Path $config) {
    $settings = @{}
    foreach ($line in Get-Content $config) {
        if ($line -match '^\s*([A-Z_]+)\s*=(.*)$') { $settings[$Matches[1]] = $Matches[2].Trim() }
    }
    if ($settings.TLS_DIR) {
        $tls = $settings.TLS_DIR.Trim('"', "'")
        if (![IO.Path]::IsPathRooted($tls)) { $tls = Join-Path $root $tls }
    }
    # Extend only a complete V12 or 4.1 installation. Never reconstruct half a credential pair.
    $missing = @($required | Where-Object { !$settings.ContainsKey($_) })
    $v12 = $missing.Count -eq $required.Count -and !$settings.ContainsKey('TASKFLOW_RABBIT_PASSWORD')
    $legacy = $missing.Count -eq 2 -and $settings.TASKFLOW_RABBIT_PASSWORD -and
        $settings.TASKFLOW_NOTIFICATIONS_DB_PASSWORD -and $settings.TASKFLOW_SERVICE_KEY
    if (!$settings.TASKFLOW_DB_PASSWORD -or !$settings.TASKFLOW_JWT_SECRET -or !$settings.GRAFANA_PASSWORD -or
        ($missing.Count -and !$v12 -and !$legacy)) {
        throw 'El archivo de claves está incompleto. Restáuralo desde una copia antes de arrancar.'
    }
    if (!$v12 -and (!$settings.TASKFLOW_NOTIFICATIONS_DB_PASSWORD -or
        $settings.TASKFLOW_SERVICE_KEY -cnotmatch '^[!-~]{32,}$')) {
        throw 'Revisa las claves de notificaciones en .local/stack.env.'
    }
    if (!$IsWindows) {
        chmod 700 $folder
        chmod 600 $config
        if ($LASTEXITCODE) { throw 'No se pudieron proteger las claves locales.' }
    }
    if ($missing.Count) {
        $extra = $missing | ForEach-Object { "$_=$(New-TaskFlowSecret)" }
        Add-Content -Path $config -Value (@('') + $extra) -Encoding utf8
        Write-Host 'Se han añadido las claves nuevas de la pila local. Actualiza el respaldo.'
    }
    Initialize-LocalTransport
    return
}

New-Item -ItemType Directory -Path $tls -Force | Out-Null
if ((Test-Path "$tls/key.pem") -or (Test-Path "$tls/cert.pem")) { throw 'Ya existe un certificado local.' }
if (!$IsWindows) {
    chmod 700 $folder $tls
    if ($LASTEXITCODE) { throw 'No se pudo proteger el directorio de claves.' }
}
$rsa = [Security.Cryptography.RSA]::Create(3072)
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=localhost', $rsa, [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $names = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $names.AddDnsName('localhost')
    $names.AddIpAddress([Net.IPAddress]::Loopback)
    $request.CertificateExtensions.Add($names.Build())
    $cert = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-1), [DateTimeOffset]::UtcNow.AddDays(60))
    try { $cert.ExportCertificatePem() | Set-Content "$tls/cert.pem" -Encoding ascii }
    finally { $cert.Dispose() }
    $rsa.ExportPkcs8PrivateKeyPem() | Set-Content "$tls/key.pem" -Encoding ascii
} finally { $rsa.Dispose() }

@(
    "TASKFLOW_DB_PASSWORD=$(New-TaskFlowSecret)"
    "TASKFLOW_JWT_SECRET=$(New-TaskFlowSecret)"
    "GRAFANA_PASSWORD=$(New-TaskFlowSecret)"
    'TASKFLOW_TRACE_SAMPLE_RATE=1.0'
    foreach ($name in $required) { "$name=$(New-TaskFlowSecret)" }
    'TASKFLOW_MAIL_FROM=no-reply@taskflow.local'
    'SMTP_HOST=mail'
    'SMTP_PORT=1025'
    'SMTP_TLS=false'
    'SMTP_AUTH=false'
) | Set-Content $config -Encoding ascii
if (!$IsWindows) {
    chmod 600 $config "$tls/key.pem"
    if ($LASTEXITCODE) { throw 'No se pudieron proteger las claves.' }
}
Initialize-LocalTransport
Write-Host 'Entorno local creado en .local. No compartas estos archivos.'
