# A 桌面应用启动器（gsh 动作实际执行的脚本）
# 判定「应用是否已在运行」要看 Electron 进程，而不是只看 API 端口：
# 只残留 API 时端口仍被占用，旧逻辑会直接跳过启动，表现得就像点了没反应。

$ErrorActionPreference = 'SilentlyContinue'
$Project = 'L:\gitpro\A'
$LogPath = Join-Path $env:TEMP 'a-launch.log'

function Write-Log([string]$Message) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Add-Content -Path $LogPath -Value $line -Encoding utf8
}

function Test-ApiReady {
  try {
    $response = Invoke-WebRequest -Uri 'http://127.0.0.1:3001/api/ready' -TimeoutSec 2 -UseBasicParsing
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}

if (-not (Test-Path (Join-Path $Project 'package.json'))) {
  Write-Log "ERROR project not found: $Project"
  exit 1
}

# 1) 应用已在运行（Electron 进程属于本项目）
$running = Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$Project*" }
if ($running) {
  Write-Log 'app already running, launch skipped'
  exit 0
}

# 2) 端口被占：只清理属于本项目的进程，其他程序占用时直接跳过
$apiReady = Test-ApiReady
$listeners = Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue
$foreign = @()
if ($listeners) {
  foreach ($ownerPid in ($listeners | Select-Object -ExpandProperty OwningProcess -Unique)) {
    $owner = Get-Process -Id $ownerPid -ErrorAction SilentlyContinue
    if (-not $owner) { continue }
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$ownerPid" -ErrorAction SilentlyContinue
    $cmdLine = [string]$info.CommandLine
    $ownedByProject = ($owner.Path -like "$Project*") -or ($cmdLine -match 'gitpro[\\/]A(?![A-Za-z0-9_.-])')
    if (-not $ownedByProject) { $foreign += $owner; continue }
    if (-not $apiReady -and $owner.ProcessName -in @('node', 'cmd')) {
      Write-Log ("killing unhealthy {0} {1} on 3001" -f $owner.ProcessName, $ownerPid)
      Stop-Process -Id $ownerPid -Force
    }
  }
  if ($foreign) {
    $names = ($foreign | ForEach-Object { "$($_.ProcessName)#$($_.Id)" }) -join ','
    Write-Log "port 3001 held by $names, skip launching"
    exit 2
  }
  if (-not $apiReady) { Start-Sleep -Milliseconds 600 }
}

# 2.5) 没有 Electron 说明上次的 dev 栈已经废弃：清掉残留的 electron-vite / dev-desktop / vite。
# 留着它们会占住 5173，新实例只能换端口，Electron 打开时容易白屏（ERR_FAILED）。
# 健康的 API 进程保留，启动器会直接复用，省掉冷启动。
$stale = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  $_.Name -eq 'node.exe' -and $_.CommandLine -match 'gitpro[\\/]A(?![A-Za-z0-9_.-])'
}
foreach ($process in $stale) {
  if ($process.CommandLine -match 'apps/api/src/server' -and $apiReady) { continue }
  Write-Log ("killing stale dev process {0}" -f $process.ProcessId)
  Stop-Process -Id $process.ProcessId -Force
}
Start-Sleep -Milliseconds 600

# 2.7) 应用「服务设置」里存的本机地址必须和 API 端口一致。
# 端口错位时主进程会一直 ECONNREFUSED，表现为窗口打得开但一直连不上。
$envText = (Get-Content (Join-Path $Project '.env') -Raw) -replace [string][char]0xFEFF, ''
$apiPort = [regex]::Match($envText, '(?m)^PORT=(\d+)').Groups[1].Value
if (-not $apiPort) { $apiPort = '3001' }
$configPath = Join-Path $env:APPDATA 'A\config.json'
if (Test-Path $configPath) {
  try {
    $config = Get-Content $configPath -Raw | ConvertFrom-Json
    if ($config.serverUrl) {
      $uri = [Uri]$config.serverUrl
      $isLocal = $uri.Host -in @('localhost', '127.0.0.1', '[::1]')
      if ($isLocal -and $uri.Port -ne [int]$apiPort) {
        $fixed = "http://localhost:$apiPort"
        $config.serverUrl = $fixed
        $json = $config | ConvertTo-Json -Depth 10
        [System.IO.File]::WriteAllText($configPath, $json, (New-Object System.Text.UTF8Encoding($false)))
        Write-Log ("config serverUrl {0} != API port {1}, pointed to {2}" -f $uri.Port, $apiPort, $fixed)
      }
    }
  } catch {
    Write-Log 'config.json unreadable, skipped'
  }
}

# 3) 启动
Write-Log 'launching A'
Start-Process -FilePath (Join-Path $Project 'scripts\start-a-run.cmd') -WindowStyle Hidden
exit 0
