# 注册“A 自动更新”计划任务：定期运行 AUpdate.exe（跟随 origin/main）。
# 用法：powershell -ExecutionPolicy Bypass -File scripts\install-update-task.ps1 [-IntervalMinutes 60] [-Remove]
param(
  [int]$IntervalMinutes = 60,
  [switch]$Remove
)

$taskName = 'A Auto Update'
$exe = 'L:\gitpro\A\tools\AUpdate.exe'

if ($Remove) {
  schtasks /Delete /TN "$taskName" /F 2>$null | Out-Null
  Write-Host "已移除计划任务：$taskName"
  exit 0
}

if (-not (Test-Path $exe)) { throw "找不到更新器：$exe（先运行 scripts\build-update-exe.ps1）" }

$action = "`"$exe`""
schtasks /Create /TN "$taskName" /SC MINUTE /MO $IntervalMinutes /TR $action /RL LIMITED /F | Out-Null
if ($LASTEXITCODE -ne 0) { throw '创建计划任务失败' }
Write-Host "已注册：$taskName，每 $IntervalMinutes 分钟检查一次（工作区有未提交改动或冲突时会自动跳过/中止）"
Write-Host "查看：schtasks /Query /TN `"$taskName`" /V /FO LIST"
Write-Host "移除：powershell -File scripts\install-update-task.ps1 -Remove"
