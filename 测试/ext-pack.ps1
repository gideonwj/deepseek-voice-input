# 打包扩展：dist\deepseek-voice-input-v2.1.0.zip（zip 根目录直接是 manifest.json，不含测试/node_modules）
# 用法：pwsh -File ext-pack.ps1
$ErrorActionPreference = 'Stop'
$base = Split-Path -Parent $PSScriptRoot
$extDir = Join-Path $base 'extension'
$distDir = Join-Path $base 'dist'
$version = '2.1.0'
$zipName = "deepseek-voice-input-v$version.zip"
$zipPath = Join-Path $distDir $zipName
$stage = Join-Path $distDir 'stage'

# 清理历史命名的旧包（已更名为 deepseek-voice-input-v<版本>.zip）
Get-ChildItem -Path $distDir -Filter 'deepseek-voice-extension-*.zip' -File -ErrorAction SilentlyContinue | Remove-Item -Force

# 仅打包运行所需文件（相对 extension 根）
$runtimeFiles = @(
  'manifest.json',
  'background.js',
  'offscreen.html',
  'offscreen.js',
  'options.html',
  'options.js',
  'options.css',
  'shared\core.js',
  'shared\selectors.js',
  'shared\layout.js',
  'shared\pcm-worklet.js',
  'content\content.js',
  'icons\16.png',
  'icons\32.png',
  'icons\48.png',
  'icons\128.png'
)

# 根目录许可文件（与 manifest.json 并列放到 zip 根目录：Apache-2.0 全文 / 文档 CC BY 4.0 声明 / NOTICE）
$rootLicenseFiles = @('LICENSE', 'LICENSE-DOCS.md', 'NOTICE.md')

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

foreach ($rel in $runtimeFiles) {
  $src = Join-Path $extDir $rel
  if (-not (Test-Path $src)) { throw "缺少运行文件：$src" }
  $dst = Join-Path $stage $rel
  $dstParent = Split-Path -Parent $dst
  New-Item -ItemType Directory -Force -Path $dstParent | Out-Null
  Copy-Item $src $dst -Force
}

foreach ($rel in $rootLicenseFiles) {
  $src = Join-Path $base $rel
  if (-not (Test-Path $src)) { throw "缺少许可文件：$src" }
  Copy-Item $src (Join-Path $stage $rel) -Force
}

if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zipPath -CompressionLevel Optimal -Force

# 列出 zip 条目，确认 manifest.json 在根目录
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
$entries = $zip.Entries | ForEach-Object { $_.FullName }
$zip.Dispose()
Write-Host 'zip 条目：'
$entries | ForEach-Object { Write-Host "  $_" }
if ($entries -notcontains 'manifest.json') { throw 'manifest.json 不在 zip 根目录' }

# SHA256
$hash = (Get-FileHash $zipPath -Algorithm SHA256).Hash.ToLower()
$shaLine = "$hash  $zipName"
Set-Content -Path (Join-Path $distDir 'SHA256.txt') -Value $shaLine -Encoding ascii -NoNewline
Write-Host "`n$shaLine"

Remove-Item $stage -Recurse -Force
Write-Host "`nzip: $zipPath ($((Get-Item $zipPath).Length) 字节)"
