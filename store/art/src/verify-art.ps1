$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$art = Split-Path $PSScriptRoot -Parent
$repo = [IO.Path]::GetFullPath((Join-Path $art '../..'))
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
public static class ArtworkCompare {
    public static string Run(string original, string rendered, string output) {
        using (var a = new Bitmap(original))
        using (var b = new Bitmap(rendered))
        using (var overlay = new Bitmap(1024,1024))
        using (var diff = new Bitmap(1024,1024))
        using (var sheet = new Bitmap(1536,512)) {
            double sum=0; int different=0, close=0;
            for(int y=0;y<1024;y++) for(int x=0;x<1024;x++) {
                Color p=a.GetPixel(x,y), q=b.GetPixel(x,y);
                int pr=p.R*p.A/255, pg=p.G*p.A/255, pb=p.B*p.A/255;
                int qr=q.R*q.A/255, qg=q.G*q.A/255, qb=q.B*q.A/255;
                int dr=Math.Abs(pr-qr), dg=Math.Abs(pg-qg), db=Math.Abs(pb-qb), da=Math.Abs(p.A-q.A);
                int max=Math.Max(Math.Max(dr,dg),Math.Max(db,da));
                sum+=dr+dg+db+da;
                if(max>16) different++;
                if(max<=2) close++;
                // Composite both onto the same neutral background, then average 50/50.
                int r=(pr+qr+(510-p.A-q.A)*17/255)/2;
                int g=(pg+qg+(510-p.A-q.A)*23/255)/2;
                int bl=(pb+qb+(510-p.A-q.A)*22/255)/2;
                overlay.SetPixel(x,y,Color.FromArgb(r,g,bl));
                diff.SetPixel(x,y,Color.FromArgb(Math.Min(255,dr*8+17),Math.Min(255,dg*8+23),Math.Min(255,Math.Max(db,da)*8+22)));
            }
            overlay.Save(System.IO.Path.Combine(output,"mark-overlay-1024.png"),ImageFormat.Png);
            using(var g=Graphics.FromImage(sheet)) {
                g.Clear(Color.FromArgb(17,23,22));
                g.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.DrawImage(a,0,0,512,512); g.DrawImage(b,512,0,512,512); g.DrawImage(diff,1024,0,512,512);
            }
            sheet.Save(System.IO.Path.Combine(output,"mark-comparison-1536x512.png"),ImageFormat.Png);
            double mean=sum/(1024.0*1024*4), high=different*100.0/(1024*1024), near=close*100.0/(1024*1024);
            string report=String.Format(System.Globalization.CultureInfo.InvariantCulture,
                "{{\"meanAbsolutePremultipliedChannelError\":{0:F6},\"pixelsWithin2Percent\":{1:F6},\"pixelsOver16Percent\":{2:F6},\"comparison\":\"left: supplied PNG; middle: SVG render; right: absolute difference x8\",\"overlay\":\"50 percent original + 50 percent SVG render, neutral background\"}}",mean,near,high);
            if(mean>1.5 || high>1) throw new Exception("Mark differs from reference: "+report);
            return report;
        }
    }
}
'@
$report = [ArtworkCompare]::Run((Join-Path $repo 'src-tauri/icons/app-icon.png'), (Join-Path $art 'mark-render-1024.png'), $art)
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'mark-verification.json'), $report, [Text.UTF8Encoding]::new($false))
Write-Output $report
$manifest = Get-Content (Join-Path $PSScriptRoot 'manifest.json') -Raw | ConvertFrom-Json
$manifest += @(
    @{ output='mark-overlay-1024.png'; width=1024; height=1024 },
    @{ output='mark-comparison-1536x512.png'; width=1536; height=512 }
)
foreach ($item in $manifest) {
    $bytes=[IO.File]::ReadAllBytes((Join-Path $art $item.output))
    $w=[byte[]]$bytes[16..19]; [Array]::Reverse($w)
    $h=[byte[]]$bytes[20..23]; [Array]::Reverse($h)
    if([BitConverter]::ToInt32($w,0) -ne $item.width -or [BitConverter]::ToInt32($h,0) -ne $item.height) { throw "PNG header mismatch: $($item.output)" }
}
Write-Output 'All PNG dimensions verified from IHDR headers.'
