$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$culture = [Globalization.CultureInfo]::InvariantCulture
function N([double]$v) { $v.ToString('0.###', $culture) }
$family = New-Object Drawing.FontFamily('Segoe UI Semibold')
$path = New-Object Drawing.Drawing2D.GraphicsPath
$format = [Drawing.StringFormat]::GenericTypographic.Clone()
$path.AddString('Segirt', $family, 0, 256, [Drawing.PointF]::new(0, 0), $format)
$bounds = $path.GetBounds()
$matrix = New-Object Drawing.Drawing2D.Matrix
$matrix.Translate(-$bounds.X, -$bounds.Y)
$path.Transform($matrix)
$points = $path.PathPoints
$types = $path.PathTypes
$parts = [Collections.Generic.List[string]]::new()
for ($i = 0; $i -lt $points.Length; $i++) {
    $type = $types[$i] -band 7
    if ($type -eq 0) { $parts.Add("M$(N $points[$i].X) $(N $points[$i].Y)") }
    elseif ($type -eq 1) { $parts.Add("L$(N $points[$i].X) $(N $points[$i].Y)") }
    elseif ($type -eq 3) {
        $parts.Add("C$(N $points[$i].X) $(N $points[$i].Y) $(N $points[$i+1].X) $(N $points[$i+1].Y) $(N $points[$i+2].X) $(N $points[$i+2].Y)")
        $i += 2
    } else { throw "Unexpected path type: $type" }
    if ($types[$i] -band 128) { $parts.Add('Z') }
}
$result = @{ family = 'Segoe UI Semibold'; width = $bounds.Width; height = $bounds.Height; d = ($parts -join ' ') } | ConvertTo-Json -Compress
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'wordmark-path.json'), $result, [Text.UTF8Encoding]::new($false))
$matrix.Dispose(); $path.Dispose(); $format.Dispose(); $family.Dispose()
