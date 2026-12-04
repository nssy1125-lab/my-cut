# Build MY CUT on this Windows computer and put it on the desktop. Run again to update.
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new()
$here = $PSScriptRoot
Set-Location -LiteralPath $here

function Stop-Here($say) { Write-Host $say -ForegroundColor Red; exit 1 }
# a tool that was just installed is only on the PATH of new windows
function Update-Path {
  # each folder once: cmd stops reading a PATH that is too long
  $all = @($env:Path, [Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User')) -join ';'
  $env:Path = ($all -split ';' | Where-Object { $_ } | ForEach-Object { $_.TrimEnd('\') } | Select-Object -Unique) -join ';'
}
function Has($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }
function Get-Tool($name, $id) {
  if (Has $name) { return }
  if (-not (Has 'winget')) { Stop-Here "还没有 $name，这台电脑也没有 winget。先到 Microsoft Store 更新「应用安装程序」（App Installer），再运行一次。" }
  Write-Host "  装 $id"
  winget install --id $id --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-Host
  Update-Path
}

$electron = Join-Path $here 'node_modules\electron\dist\electron.exe'
if (Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $electron }) { Stop-Here 'MY CUT 正开着。请先关掉，再运行一次。' }

Write-Host '1/4 检查要用的工具'
Update-Path
Get-Tool 'node' 'OpenJS.NodeJS.LTS'
Get-Tool 'ffmpeg' 'Gyan.FFmpeg'
Get-Tool 'uv' 'astral-sh.uv'
if (-not (Has 'node')) { Stop-Here 'Node 装好了，但这个窗口还看不到。关掉窗口，再运行一次。' }
if ([int](node -p 'process.versions.node.split(String.fromCharCode(46))[0]') -lt 22) { Stop-Here "Node 太旧了（$(node -v)），要 22 或更新。运行：winget upgrade OpenJS.NodeJS.LTS" }

Write-Host '2/4 下载要用的零件（第一次要几分钟）'
$lock = Get-Item 'package-lock.json'
$had = Get-Item 'node_modules\.package-lock.json' -ErrorAction SilentlyContinue
if (-not $had -or $had.LastWriteTime -lt $lock.LastWriteTime) {
  npm.cmd ci --no-audit --no-fund
  if ($LASTEXITCODE) { Stop-Here '下载没有完成。看看网络，再运行一次。' }
}
if (-not (Test-Path -LiteralPath $electron)) {
  node 'node_modules\electron\install.js'
  if (-not (Test-Path -LiteralPath $electron)) { Stop-Here 'Electron 没有下载完。看看网络，再运行一次。' }
}

Write-Host '3/4 建 App'
npm.cmd run build
if ($LASTEXITCODE) { Stop-Here '没有建成功，把上面的字贴给 Claude 或 Codex 看。' }

Write-Host '4/4 放到桌面和开始菜单'
$shell = New-Object -ComObject WScript.Shell
foreach ($d in 'Desktop', 'Programs') {
  $to = [Environment]::GetFolderPath($d)
  if (-not $to) { continue }
  $s = $shell.CreateShortcut((Join-Path $to 'MY CUT.lnk'))
  $s.TargetPath = $electron
  $s.Arguments = '"' + $here + '"'
  $s.WorkingDirectory = $here
  $s.IconLocation = Join-Path $here 'build\icon.ico'
  $s.Save()
}
$bin = Join-Path $here 'bin'
$mine = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($mine -split ';') -notcontains $bin) { [Environment]::SetEnvironmentVariable('Path', ((@($mine, $bin) | Where-Object { $_ }) -join ';').Replace(';;', ';'), 'User') }

Write-Host ''
if (-not (Has 'ffmpeg')) { Write-Host '还差 ffmpeg，没有它不能导入影片：winget install Gyan.FFmpeg' -ForegroundColor Yellow }
if (-not (Has 'uv')) { Write-Host '还差 uv，没有它不能自动听写：winget install astral-sh.uv' -ForegroundColor Yellow }
Write-Host '装好了。点两下桌面上的 MY CUT。' -ForegroundColor Green
Write-Host '要叫 Claude 或 Codex 帮你剪：先把它关掉再打开一次，它才找得到 mycut。'
