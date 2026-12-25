# Build MY CUT on this Windows computer and put it on the desktop. Run again to update.
# -Reopen <pid>: started by the app itself; waits until it has closed and opens it again at the end.
param([int]$Reopen = 0)
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new()
$here = $PSScriptRoot
Set-Location -LiteralPath $here

function Stop-Here($say) {
  Write-Host $say -ForegroundColor Red
  if ($Reopen) {
    Write-Host "更新没有完成。到 $here 点两下 install.cmd 再试一次；还是不行，把上面的字贴给 Claude 或 Codex。" -ForegroundColor Yellow
    if (-not $env:CI) { Read-Host '按 Enter 关掉这个窗口' | Out-Null }
  }
  exit 1
}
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
function Test-Open { [bool](Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $electron }) }
if ($Reopen) {
  Write-Host 'MY CUT 正在更新，大约几分钟。做好会自己打开，先不要关这个窗口。' -ForegroundColor Cyan
  for ($i = 0; $i -lt 120 -and (Test-Open); $i++) { Start-Sleep -Milliseconds 500 }
}
if (Test-Open) { Stop-Here 'MY CUT 正开着。请先关掉，再运行一次。' }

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
# by hand: the usual way (WScript.Shell) cannot write a Chinese folder name on an English Windows
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Runtime.InteropServices.ComTypes; using System.Text;
[ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellLinkW {
  void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder f, int n, IntPtr d, uint x);
  void GetIDList(out IntPtr p); void SetIDList(IntPtr p);
  void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetHotkey(out short k); void SetHotkey(short k); void GetShowCmd(out int c); void SetShowCmd(int c);
  void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, out int i); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
  void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); void Resolve(IntPtr h, uint f); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
}
public static class Link {
  public static void Make(string at, string target, string args, string dir, string icon) {
    var l = (IShellLinkW)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046")));
    l.SetPath(target); l.SetArguments(args); l.SetWorkingDirectory(dir); l.SetIconLocation(icon, 0);
    ((IPersistFile)l).Save(at, true);
  }
}
'@
foreach ($d in 'Desktop', 'Programs') {
  $to = [Environment]::GetFolderPath($d)
  if ($to) { [Link]::Make((Join-Path $to 'MY CUT.lnk'), $electron, ('"' + $here + '"'), $here, (Join-Path $here 'build\icon.ico')) }
}
$bin = Join-Path $here 'bin'
$mine = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($mine -split ';') -notcontains $bin) { [Environment]::SetEnvironmentVariable('Path', ((@($mine, $bin) | Where-Object { $_ }) -join ';').Replace(';;', ';'), 'User') }

Write-Host ''
if (-not (Has 'ffmpeg')) { Write-Host '还差 ffmpeg，没有它不能导入影片：winget install Gyan.FFmpeg' -ForegroundColor Yellow }
if (-not (Has 'uv')) { Write-Host '还差 uv，没有它不能自动听写：winget install astral-sh.uv' -ForegroundColor Yellow }
Write-Host '装好了。点两下桌面上的 MY CUT。' -ForegroundColor Green
Write-Host '要叫 Claude 或 Codex 帮你剪：先把它关掉再打开一次，它才找得到 mycut。'
if ($Reopen) { Start-Process -FilePath $electron -ArgumentList ('"' + $here + '"') -WorkingDirectory $here }
