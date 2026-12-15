<#
  把網站上傳到自己的伺服器（Windows 內建的 ssh/scp，不用另外裝東西）

  第一次（設定伺服器 + 上傳網站）：
      .\deploy.ps1 -Server root@1.2.3.4 -Setup
  之後每次更新網站：
      .\deploy.ps1 -Server root@1.2.3.4
  不想每次打密碼（設定一次金鑰登入）：
      .\deploy.ps1 -Server root@1.2.3.4 -SetupKey
  上傳別的版本資料夾：
      .\deploy.ps1 -Server root@1.2.3.4 -SiteDir D:\...\BABGWorld_package_v3_xxx

  每次上傳都放到伺服器的新資料夾 releases\<時間>，傳完才一次切換，保留最近 5 版。
#>
param(
    [Parameter(Mandatory = $true)][string]$Server,   # 例如 root@1.2.3.4 或 ubuntu@1.2.3.4
    [int]$Port = 22,
    [string]$SiteDir = (Split-Path -Parent $PSScriptRoot),
    [switch]$Setup,
    [switch]$SetupKey
)
$ErrorActionPreference = 'Stop'
$RemoteRoot = '/var/www/babgworld'

function Invoke-Native([string]$What, [scriptblock]$Cmd) {
    & $Cmd
    if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE)" }
}
function Write-Lf([string]$Src, [string]$Dst) {
    # 轉成 Linux 換行（LF）、UTF-8 無 BOM，避免 bash 讀不懂 Windows 換行
    $t = [IO.File]::ReadAllText($Src, [Text.Encoding]::UTF8) -replace "`r`n", "`n"
    [IO.File]::WriteAllText($Dst, $t, (New-Object Text.UTF8Encoding $false))
}

foreach ($t in 'ssh', 'scp') {
    if (-not (Get-Command $t -ErrorAction SilentlyContinue)) {
        throw "$t not found. Enable it: Settings > System > Optional features > OpenSSH Client"
    }
}

# ---- 金鑰登入（可選，設定一次就不用再打密碼） ----
if ($SetupKey) {
    $key = Join-Path $env:USERPROFILE '.ssh\id_ed25519'
    if (-not (Test-Path $key)) {
        New-Item -ItemType Directory -Force (Split-Path $key) | Out-Null
        Write-Host 'Creating an SSH key. Press Enter at the passphrase questions to leave it empty.' -ForegroundColor Cyan
        Invoke-Native 'ssh-keygen' { ssh-keygen -t ed25519 -f $key }
    }
    Write-Host "Copying your public key to $Server (enter the server password one last time) ..." -ForegroundColor Cyan
    Invoke-Native 'copy key' {
        Get-Content "$key.pub" | ssh -p $Port $Server 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && tr -d ''\r'' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'
    }
    Write-Host 'Done. From now on deploy.ps1 will not ask for the password.' -ForegroundColor Green
    if (-not $Setup) { return }
}

$SiteDir = (Resolve-Path $SiteDir).Path
if (-not (Test-Path (Join-Path $SiteDir 'index.html'))) { throw "No index.html in $SiteDir" }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$work = Join-Path $env:TEMP "babgworld-deploy\$stamp"
New-Item -ItemType Directory -Force $work | Out-Null

try {
    # ---- 第一次：設定伺服器 ----
    if ($Setup) {
        Write-Host "== Setting up server $Server ==" -ForegroundColor Cyan
        Write-Lf (Join-Path $PSScriptRoot 'server-setup.sh')   (Join-Path $work 'babgworld-setup.sh')
        Write-Lf (Join-Path $PSScriptRoot 'nginx-site.conf')   (Join-Path $work 'babgworld-nginx.conf')
        Invoke-Native 'upload setup files' { scp -P $Port (Join-Path $work 'babgworld-setup.sh') (Join-Path $work 'babgworld-nginx.conf') "${Server}:/tmp/" }
        Invoke-Native 'server setup' { ssh -t -p $Port $Server 'if [ $(id -u) -eq 0 ]; then bash /tmp/babgworld-setup.sh /tmp/babgworld-nginx.conf; else sudo bash /tmp/babgworld-setup.sh /tmp/babgworld-nginx.conf; fi' }
    }

    # ---- 整理要上傳的檔案（排除 _deploy、工具、備份檔） ----
    $stage = Join-Path $work 'site'
    Write-Host "== Packing site from $SiteDir ==" -ForegroundColor Cyan
    robocopy $SiteDir $stage /E /NFL /NDL /NJH /NJS /NP `
        /XD _deploy .git .vscode .claude node_modules tools `
        /XF *.ps1 *.md *.bak *.tmp Thumbs.db desktop.ini .DS_Store | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed (exit code $LASTEXITCODE)" }
    $files = Get-ChildItem -Recurse -File $stage
    $mb = [math]::Round(($files | Measure-Object Length -Sum).Sum / 1MB, 1)
    Write-Host "   $($files.Count) files, $mb MB"

    # ---- 上傳到新的版本資料夾，傳完再切換 ----
    $release = "$RemoteRoot/releases/$stamp"
    Write-Host "== Uploading to ${Server}:$release ==" -ForegroundColor Cyan
    $t0 = Get-Date
    Invoke-Native 'upload' { scp -r -P $Port $stage "${Server}:$release" }
    Write-Host ("   uploaded in {0:N0} s" -f ((Get-Date) - $t0).TotalSeconds)

    Write-Host '== Switching live site to the new version ==' -ForegroundColor Cyan
    $switch = "set -e; cd $RemoteRoot; chmod -R a+rX releases/$stamp; " +
              "ln -sfn releases/$stamp current.tmp; mv -Tf current.tmp current; " +
              "(command -v restorecon >/dev/null 2>&1 && restorecon -R releases/$stamp) || true; " +
              "ls -1dt releases/*/ | tail -n +6 | xargs -r rm -rf; " +
              "echo live: `$(readlink current)"
    Invoke-Native 'switch' { ssh -p $Port $Server $switch }

    $hostOnly = ($Server -split '@')[-1]
    Write-Host ''
    Write-Host "Done. Open: http://$hostOnly/" -ForegroundColor Green
}
finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
