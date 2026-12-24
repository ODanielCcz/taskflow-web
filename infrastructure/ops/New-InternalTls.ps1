#requires -Version 7.2
using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates

param([Parameter(Mandatory)][string]$Directory, [switch]$Mail)
$ErrorActionPreference = 'Stop'

# Local certificates are never silently renewed. Replacing just the root would disconnect workers.
$names = if ($Mail) { @('mail') } else { @('api', 'broker') }
$files = @('ca.pem') + @($names | ForEach-Object { "$_.pem"; "$_-key.pem" })
if (Test-Path $Directory) {
    if (@($files | Where-Object { !(Test-Path (Join-Path $Directory $_) -PathType Leaf) }).Count) {
        throw 'La carpeta TLS interna está incompleta. Restaura el conjunto de certificados y claves.'
    }
    return
}
New-Item -ItemType Directory -Path $Directory | Out-Null
if (!$IsWindows) {
    chmod 700 $Directory
    if ($LASTEXITCODE) { throw 'No se pudo proteger el directorio de certificados.' }
}

function New-TaskFlowRequest([string]$Name, [RSA]$Key, [bool]$Authority) {
    $request = [CertificateRequest]::new("CN=$Name", $Key, [HashAlgorithmName]::SHA256, [RSASignaturePadding]::Pkcs1)
    $request.CertificateExtensions.Add([X509BasicConstraintsExtension]::new($Authority, $Authority, 0, $true))
    $usage = if ($Authority) { [X509KeyUsageFlags]::KeyCertSign } else {
        [X509KeyUsageFlags]::DigitalSignature -bor [X509KeyUsageFlags]::KeyEncipherment
    }
    $request.CertificateExtensions.Add([X509KeyUsageExtension]::new($usage, $true))
    $request.CertificateExtensions.Add([X509SubjectKeyIdentifierExtension]::new($request.PublicKey, $false))
    return $request
}

$start = [DateTimeOffset]::UtcNow.AddMinutes(-5)
$rootKey = [RSA]::Create(3072)
try {
    $issuer = if ($Mail) { 'TaskFlow SMTP local' } else { 'TaskFlow local' }
    $root = New-TaskFlowRequest $issuer $rootKey $true
    $ca = $root.CreateSelfSigned($start, $start.AddYears(1))
    $ca.ExportCertificatePem() | Set-Content (Join-Path $Directory 'ca.pem') -Encoding ascii
    foreach ($name in $names) {
        $key = [RSA]::Create(2048)
        try {
            $request = New-TaskFlowRequest $name $key $false
            $san = [SubjectAlternativeNameBuilder]::new()
            $san.AddDnsName($name)
            if ($name -eq 'api' -or $name -eq 'mail') { $san.AddIpAddress([Net.IPAddress]::Loopback) }
            $request.CertificateExtensions.Add($san.Build())
            $purposes = [OidCollection]::new()
            [void]$purposes.Add([Oid]::new('1.3.6.1.5.5.7.3.1'))
            $request.CertificateExtensions.Add([X509EnhancedKeyUsageExtension]::new($purposes, $false))
            $cert = $request.Create($ca, $start, $start.AddDays(90), [RandomNumberGenerator]::GetBytes(16))
            try { $cert.ExportCertificatePem() | Set-Content (Join-Path $Directory "$name.pem") -Encoding ascii }
            finally { $cert.Dispose() }
            $private = Join-Path $Directory "$name-key.pem"
            $key.ExportPkcs8PrivateKeyPem() | Set-Content $private -Encoding ascii
            if (!$IsWindows) {
                chmod 600 $private
                if ($LASTEXITCODE) { throw 'No se pudo proteger una clave privada.' }
            }
        } finally { $key.Dispose() }
    }
} finally {
    if ($ca) { $ca.Dispose() }
    $rootKey.Dispose()
}
