#requires -Version 7.2
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '../..'
$folder = Join-Path $root '.local'
$tls = Join-Path $folder 'tls'
$config = Join-Path $folder 'stack.env'
if (Test-Path $config) { throw 'Ya existe .local/stack.env. Se conservan las claves actuales.' }
New-Item -ItemType Directory -Path $tls -Force | Out-Null
if ((Test-Path "$tls/key.pem") -or (Test-Path "$tls/cert.pem")) { throw 'Ya existe un certificado local.' }
function New-TaskFlowSecret {
    [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
}
$rsa = [Security.Cryptography.RSA]::Create(3072)
$request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
    'CN=localhost', $rsa, [Security.Cryptography.HashAlgorithmName]::SHA256,
    [Security.Cryptography.RSASignaturePadding]::Pkcs1)
$names = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
$names.AddDnsName('localhost')
$names.AddIpAddress([Net.IPAddress]::Loopback)
$request.CertificateExtensions.Add($names.Build())
$cert = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-1), [DateTimeOffset]::UtcNow.AddDays(60))
$cert.ExportCertificatePem() | Set-Content "$tls/cert.pem" -Encoding ascii
$rsa.ExportPkcs8PrivateKeyPem() | Set-Content "$tls/key.pem" -Encoding ascii
$rsa.Dispose()
$cert.Dispose()
@(
    "TASKFLOW_DB_PASSWORD=$(New-TaskFlowSecret)"
    "TASKFLOW_JWT_SECRET=$(New-TaskFlowSecret)"
    "GRAFANA_PASSWORD=$(New-TaskFlowSecret)"
    'TASKFLOW_MAIL_FROM=no-reply@taskflow.local'
    'SMTP_HOST=mail'
    'SMTP_PORT=1025'
    'SMTP_TLS=false'
    'SMTP_AUTH=false'
) | Set-Content $config -Encoding ascii
Write-Host 'Entorno local creado en .local. No compartas estos archivos.'
