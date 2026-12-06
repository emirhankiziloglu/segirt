# Runs one command and reports wall time, CPU time and bytes the process wrote
# (Win32_Process.WriteTransferCount, sampled every 100 ms) as one JSON line.
#   powershell -NoProfile -File measure.ps1 -Exe <path> -ArgsJson '["a","b"]' [-KillAfterMs N]
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [Parameter(Mandatory = $true)][string]$ArgsJson,
  [int]$KillAfterMs = 0
)
$ErrorActionPreference = 'Stop'
$argList = ConvertFrom-Json $ArgsJson
$quoted = @($argList | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } })
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $Exe
$psi.Arguments = ($quoted -join ' ')
$psi.UseShellExecute = $false
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.CreateNoWindow = $true
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$p = [System.Diagnostics.Process]::Start($psi)
$outTask = $p.StandardOutput.ReadToEndAsync()
$errTask = $p.StandardError.ReadToEndAsync()
$writes = 0
$killed = $false
while (-not $p.HasExited) {
  try {
    $w = (Get-CimInstance Win32_Process -Filter "ProcessId = $($p.Id)" -ErrorAction Stop).WriteTransferCount
    if ($w -gt $writes) { $writes = $w }
  } catch {}
  if ($KillAfterMs -gt 0 -and $sw.ElapsedMilliseconds -ge $KillAfterMs) {
    $p.Kill()
    $killed = $true
    break
  }
  Start-Sleep -Milliseconds 100
}
$p.WaitForExit()
$sw.Stop()
$result = [ordered]@{
  wall_ms     = $sw.Elapsed.TotalMilliseconds
  cpu_ms      = $p.TotalProcessorTime.TotalMilliseconds
  write_bytes = [int64]$writes
  exit        = $p.ExitCode
  killed      = $killed
  stdout      = $outTask.Result
  stderr      = $errTask.Result
}
$result | ConvertTo-Json -Compress
