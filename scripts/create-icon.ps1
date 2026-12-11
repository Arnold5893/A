param([string]$Source='')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$taskResource=Join-Path $PSScriptRoot '../apps/desktop/resources'
if (-not $Source) { $Source=Join-Path $taskResource 'icon.png' }
$taskSourceBytes=[System.IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $Source))
$taskInput=[System.IO.MemoryStream]::new($taskSourceBytes,$false)
$taskOriginal=[System.Drawing.Image]::FromStream($taskInput)
function New-IconPng([int]$Size) {
 $taskBitmap=[System.Drawing.Bitmap]::new($Size,$Size,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
 $taskGraphics=[System.Drawing.Graphics]::FromImage($taskBitmap)
 $taskStream=[System.IO.MemoryStream]::new()
 try {
  $taskGraphics.Clear([System.Drawing.Color]::Transparent)
  $taskGraphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $taskGraphics.PixelOffsetMode=[System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $taskScale=[Math]::Min($Size/$taskOriginal.Width,$Size/$taskOriginal.Height)
  $taskWidth=[int][Math]::Round($taskOriginal.Width*$taskScale)
  $taskHeight=[int][Math]::Round($taskOriginal.Height*$taskScale)
  $taskGraphics.DrawImage($taskOriginal,[int](($Size-$taskWidth)/2),[int](($Size-$taskHeight)/2),$taskWidth,$taskHeight)
  $taskBitmap.Save($taskStream,[System.Drawing.Imaging.ImageFormat]::Png)
  return ,$taskStream.ToArray()
 } finally { $taskStream.Dispose();$taskGraphics.Dispose();$taskBitmap.Dispose() }
}
function Write-BigEndian($Writer,[uint32]$Value) {
 $taskBytes=[BitConverter]::GetBytes($Value)
 if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($taskBytes) }
 $Writer.Write($taskBytes)
}
try {
 $taskSizes=@(16,24,32,48,64,128,256,512,1024)
 $taskPngs=@{}
 foreach($taskSize in $taskSizes){ $taskPngs[$taskSize]=New-IconPng $taskSize }
 [System.IO.File]::WriteAllBytes((Join-Path $taskResource 'icon.png'),$taskSourceBytes)
 $taskIcoSizes=@(16,24,32,48,64,128,256)
 $taskWriter=[System.IO.BinaryWriter]::new([System.IO.File]::Create((Join-Path $taskResource 'icon.ico')))
 try {
  $taskWriter.Write([uint16]0);$taskWriter.Write([uint16]1);$taskWriter.Write([uint16]$taskIcoSizes.Count)
  $taskOffset=6+16*$taskIcoSizes.Count
  foreach($taskSize in $taskIcoSizes){
   $taskDimension=if($taskSize -eq 256){0}else{$taskSize}
   $taskWriter.Write([byte]$taskDimension);$taskWriter.Write([byte]$taskDimension)
   $taskWriter.Write([byte]0);$taskWriter.Write([byte]0);$taskWriter.Write([uint16]1);$taskWriter.Write([uint16]32)
   $taskWriter.Write([uint32]$taskPngs[$taskSize].Length);$taskWriter.Write([uint32]$taskOffset)
   $taskOffset+=$taskPngs[$taskSize].Length
  }
  foreach($taskSize in $taskIcoSizes){$taskWriter.Write([byte[]]$taskPngs[$taskSize])}
 } finally {$taskWriter.Dispose()}
 $taskChunks=@{'icp4'=16;'icp5'=32;'icp6'=64;'ic07'=128;'ic08'=256;'ic09'=512;'ic10'=1024}
 $taskTotal=8
 foreach($taskType in $taskChunks.Keys){$taskTotal+=8+$taskPngs[$taskChunks[$taskType]].Length}
 $taskWriter=[System.IO.BinaryWriter]::new([System.IO.File]::Create((Join-Path $taskResource 'icon.icns')))
 try {
  $taskWriter.Write([System.Text.Encoding]::ASCII.GetBytes('icns'));Write-BigEndian $taskWriter $taskTotal
  foreach($taskType in $taskChunks.Keys){
   $taskData=[byte[]]$taskPngs[$taskChunks[$taskType]]
   $taskWriter.Write([System.Text.Encoding]::ASCII.GetBytes($taskType));Write-BigEndian $taskWriter (8+$taskData.Length);$taskWriter.Write($taskData)
  }
 } finally {$taskWriter.Dispose()}
 $taskSvg='<svg xmlns="http://www.w3.org/2000/svg" width="'+$taskOriginal.Width+'" height="'+$taskOriginal.Height+'" viewBox="0 0 '+$taskOriginal.Width+' '+$taskOriginal.Height+'"><image width="100%" height="100%" href="data:image/png;base64,'+[Convert]::ToBase64String($taskSourceBytes)+'"/></svg>'
 [System.IO.File]::WriteAllText((Join-Path $taskResource 'icon.svg'),$taskSvg,[System.Text.UTF8Encoding]::new($false))
 Write-Output 'Updated PNG, multi-size ICO, ICNS and SVG wrapper from the provided artwork.'
} finally {$taskOriginal.Dispose();$taskInput.Dispose()}
