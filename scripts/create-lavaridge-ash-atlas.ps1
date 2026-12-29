Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class LavaridgeAshAtlas {
    public static void Create(string source, string destination) {
        using (var original = new Bitmap(source))
        using (var bitmap = new Bitmap(original.Width, original.Height, PixelFormat.Format32bppArgb)) {
            using (var graphics = Graphics.FromImage(bitmap)) {
                graphics.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy;
                graphics.DrawImage(original, new Rectangle(0, 0, original.Width, original.Height),
                    0, 0, original.Width, original.Height, GraphicsUnit.Pixel);
            }
            var bounds = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
            var data = bitmap.LockBits(bounds, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            int length = data.Stride * data.Height;
            var pixels = new byte[length];
            Marshal.Copy(data.Scan0, pixels, 0, length);
            for (int i = 0; i < length; i += 4) {
                int b = pixels[i], g = pixels[i + 1], r = pixels[i + 2];
                if (pixels[i + 3] == 0 || g <= r * 1.12 || g <= b * 1.10 || g - r < 8) continue;
                int shade = (int)(r * 0.30 + g * 0.50 + b * 0.20);
                pixels[i] = (byte)Math.Max(0, shade - 3);
                pixels[i + 1] = (byte)shade;
                pixels[i + 2] = (byte)Math.Min(255, shade + 3);
            }
            Marshal.Copy(pixels, 0, data.Scan0, length);
            bitmap.UnlockBits(data);
            bitmap.Save(destination, ImageFormat.Png);
        }
    }
}
'@ -ReferencedAssemblies System.Drawing
$scriptDirectory = if ($PSScriptRoot) { $PSScriptRoot } else { Join-Path (Get-Location) 'scripts' }
[LavaridgeAshAtlas]::Create(
    (Join-Path $scriptDirectory '../public/assets/gracidea/tileset.png'),
    (Join-Path $scriptDirectory '../public/assets/overworld-custom/lavaridge-ash-tileset.png')
)
