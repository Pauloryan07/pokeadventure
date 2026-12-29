Add-Type -AssemblyName System.Drawing
$map = Get-Content 'public/assets/gracidea/hoenn/lavaridge-town.json' -Raw | ConvertFrom-Json
$atlas = [System.Drawing.Bitmap]::FromFile((Resolve-Path 'public/assets/gracidea/tileset.png').Path)
$canvas = New-Object System.Drawing.Bitmap 960,960
$g = [System.Drawing.Graphics]::FromImage($canvas)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
foreach ($layer in $map.layers) {
  if ($layer.name -eq 'collision') { continue }
  for ($y=0;$y -lt 20;$y++) { for ($x=0;$x -lt 20;$x++) {
    $gid=[int]$layer.data[$y*20+$x]
    if ($gid -le 0) { continue }
    $n=$gid-1
    $sx=2+($n%113)*18
    $sy=2+[math]::Floor($n/113)*18
    $dest=New-Object System.Drawing.Rectangle ($x*48),($y*48),48,48
    $src=New-Object System.Drawing.Rectangle $sx,$sy,16,16
    $g.DrawImage($atlas,$dest,$src,[System.Drawing.GraphicsUnit]::Pixel)
  }}
}
$font=New-Object System.Drawing.Font 'Arial',9
$pen=New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(110,255,255,255)),1
for ($i=0;$i -lt 20;$i++) { for ($j=0;$j -lt 20;$j++) {
  $g.DrawRectangle($pen,($i*48),($j*48),48,48)
  $g.DrawString("$i,$j",$font,[System.Drawing.Brushes]::Yellow,($i*48),($j*48))
}}
$canvas.Save((Join-Path (Get-Location) 'lavaridge-preview.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $canvas.Dispose(); $atlas.Dispose()
