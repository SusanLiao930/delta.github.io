<#
  在自己電腦上用「跟伺服器一樣的 Nginx 設定」跑網站，上線前先測。
      .\local-test.ps1          啟動（第一次會自動下載 Nginx for Windows，約 2 MB）
      .\local-test.ps1 -Stop    停止
  開 http://localhost:8080/ 。同一個網路的手機 / 別台電腦用  http://<本機IP>:8080/
  （Windows 防火牆跳出詢問時要按「允許」，公司網路可能仍會擋）
#>
param(
    [int]$Port = 8080,
    [string]$SiteDir = (Split-Path -Parent $PSScriptRoot),
    [switch]$Stop
)
$ErrorActionPreference = 'Stop'
$NginxVersion = '1.30.9'
$prefix = Join-Path $env:LOCALAPPDATA 'babgworld-nginx'
$exe = Join-Path $prefix "nginx-$NginxVersion\nginx.exe"
$home_ = Split-Path $exe
$p = $home_.Replace('\', '/') + '/'      # nginx 的 -p 用斜線，避免 "\"" 被當成跳脫字元

if ($Stop) {
    if (Test-Path $exe) { & $exe -p $p -s stop }
    Write-Host 'Local server stopped.'
    return
}

if (-not (Test-Path $exe)) {
    Write-Host "Downloading nginx $NginxVersion for Windows ..." -ForegroundColor Cyan
    New-Item -ItemType Directory -Force $prefix | Out-Null
    $zip = Join-Path $prefix "nginx-$NginxVersion.zip"
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing "https://nginx.org/download/nginx-$NginxVersion.zip" -OutFile $zip
    Expand-Archive $zip -DestinationPath $prefix -Force
    Remove-Item $zip
}

# 用伺服器那份 nginx-site.conf，只換掉：埠號、網站資料夾
$site = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'nginx-site.conf'), [Text.Encoding]::UTF8)
$root = (Resolve-Path $SiteDir).Path.Replace('\', '/')
$site = $site -replace '(?m)^\s*listen \[::\]:80 default_server;\s*$', ''
$site = $site -replace 'listen 80 default_server;', "listen $Port;"
$site = $site -replace 'root\s+/var/www/babgworld/current;', "root `"$root`";"
$conf = @"
worker_processes 1;
events { worker_connections 1024; }
http {
    include       mime.types;
    default_type  application/octet-stream;
$site
}
"@
[IO.File]::WriteAllText((Join-Path $home_ 'conf\nginx.conf'), $conf, (New-Object Text.UTF8Encoding $false))

& $exe -p $p -t
if ($LASTEXITCODE -ne 0) { throw 'nginx config test failed' }
if (Get-Process nginx -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) {
    & $exe -p $p -s reload
} else {
    Start-Process -FilePath $exe -ArgumentList '-p', $p -WorkingDirectory $home_ -WindowStyle Hidden
}
Start-Sleep -Milliseconds 800

$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
       Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } | Select-Object -ExpandProperty IPAddress
Write-Host ''
Write-Host "Running:  http://localhost:$Port/" -ForegroundColor Green
foreach ($ip in $ips) { Write-Host "Same network: http://${ip}:$Port/" }
Write-Host 'Stop with:  .\local-test.ps1 -Stop'
