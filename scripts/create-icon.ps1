Add-Type -AssemblyName System.Drawing
$taskSizes = @(16,24,32,48,64,128,256)
$taskImages = @()
foreach ($taskSize in $taskSizes) {
    $taskBitmap = [System.Drawing.Bitmap]::new($taskSize,$taskSize)
    $taskGraphics = [System.Drawing.Graphics]::FromImage($taskBitmap)
    $taskGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $taskGraphics.Clear([System.Drawing.Color]::Transparent)
    $taskBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(55,53,47))
    $taskGraphics.FillRectangle($taskBrush,0,0,$taskSize,$taskSize)
    $taskPoints = [System.Drawing.PointF[]]@(
      [System.Drawing.PointF]::new($taskSize*.227,$taskSize*.773),[System.Drawing.PointF]::new($taskSize*.422,$taskSize*.227),
      [System.Drawing.PointF]::new($taskSize*.578,$taskSize*.227),[System.Drawing.PointF]::new($taskSize*.773,$taskSize*.773),
      [System.Drawing.PointF]::new($taskSize*.637,$taskSize*.773),[System.Drawing.PointF]::new($taskSize*.598,$taskSize*.652),
      [System.Drawing.PointF]::new($taskSize*.395,$taskSize*.652),[System.Drawing.PointF]::new($taskSize*.355,$taskSize*.773))
    $taskGraphics.FillPolygon([System.Drawing.Brushes]::White,$taskPoints)
    $taskHole = [System.Drawing.PointF[]]@([System.Drawing.PointF]::new($taskSize*.43,$taskSize*.54),[System.Drawing.PointF]::new($taskSize*.562,$taskSize*.54),[System.Drawing.PointF]::new($taskSize*.496,$taskSize*.332))
    $taskGraphics.FillPolygon($taskBrush,$taskHole)
    $taskStream = [System.IO.MemoryStream]::new()
    $taskBitmap.Save($taskStream,[System.Drawing.Imaging.ImageFormat]::Png)
    $taskImages += ,$taskStream.ToArray()
    $taskStream.Dispose(); $taskGraphics.Dispose(); $taskBitmap.Dispose(); $taskBrush.Dispose()
}
$taskIconPath = Join-Path $PSScriptRoot '..\apps\desktop\resources\icon.ico'
$taskFile = [System.IO.File]::Create($taskIconPath)
$taskWriter = [System.IO.BinaryWriter]::new($taskFile)
$taskWriter.Write([uint16]0); $taskWriter.Write([uint16]1); $taskWriter.Write([uint16]$taskSizes.Count)
$taskOffset = 6 + 16 * $taskSizes.Count
for ($taskIndex = 0; $taskIndex -lt $taskSizes.Count; $taskIndex++) {
    $taskDimension = if ($taskSizes[$taskIndex] -eq 256) { 0 } else { $taskSizes[$taskIndex] }
    $taskWriter.Write([byte]$taskDimension); $taskWriter.Write([byte]$taskDimension)
    $taskWriter.Write([byte]0); $taskWriter.Write([byte]0); $taskWriter.Write([uint16]1); $taskWriter.Write([uint16]32)
    $taskWriter.Write([uint32]$taskImages[$taskIndex].Length); $taskWriter.Write([uint32]$taskOffset)
    $taskOffset += $taskImages[$taskIndex].Length
}
foreach ($taskImage in $taskImages) { $taskWriter.Write([byte[]]$taskImage) }
$taskWriter.Dispose(); $taskFile.Dispose()
