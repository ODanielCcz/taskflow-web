#requires -Version 7.2

function New-TaskFlowSecret {
    [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
}

function Invoke-StackCommand {
    param(
        [Parameter(Mandatory)][string[]]$Arguments,
        [ValidateSet('docker', 'node')][string]$Program = 'docker',
        [hashtable]$Environment = @{},
        [string]$InputFile,
        [switch]$Capture
    )
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $Program
    $start.WorkingDirectory = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
    $start.UseShellExecute = $false
    $start.RedirectStandardInput = [bool]$InputFile
    # SQL and k6 read UTF-8 from stdin, independently of the Windows console code page.
    if ($InputFile) { $start.StandardInputEncoding = [Text.UTF8Encoding]::new($false) }
    $start.RedirectStandardOutput = $Capture.IsPresent
    foreach ($name in @($start.Environment.Keys)) {
        if ($name -match '^(TASKFLOW_|SPRING_|COMPOSE_|SMTP_|GRAFANA_|STACK_|BENCH_|MAIL_PORT$|TLS_DIR$|HTTPS_BIND$)') {
            [void]$start.Environment.Remove($name)
        }
    }
    foreach ($name in $Environment.Keys) { $start.Environment[$name] = $Environment[$name] }
    foreach ($arg in $Arguments) { $start.ArgumentList.Add($arg) }
    $process = [Diagnostics.Process]::Start($start)
    try {
        if ($InputFile) {
            $process.StandardInput.Write([IO.File]::ReadAllText($InputFile))
            $process.StandardInput.Close()
        }
        if ($Capture) { $output = $process.StandardOutput.ReadToEnd() }
        $process.WaitForExit()
        if ($process.ExitCode) { throw "$Program terminó con código $($process.ExitCode)" }
        if ($Capture) { $output.Trim() }
    } finally { $process.Dispose() }
}
