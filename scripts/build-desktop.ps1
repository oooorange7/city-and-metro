param(
    [Parameter(Mandatory)] [string] $RuntimeZip,
    [Parameter(Mandatory)] [string] $RuntimeSha256,
    [string] $Output = (Join-Path $PSScriptRoot '../../Metro Game.exe')
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$outputFile = [System.IO.Path]::GetFullPath($Output)
$runtime = (Resolve-Path -LiteralPath $RuntimeZip).Path
if ((Get-FileHash -LiteralPath $runtime -Algorithm SHA256).Hash -ine $RuntimeSha256) {
    throw 'Electron runtime checksum mismatch'
}

$buildRoot = Join-Path $root ('../backups/desktop-build-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$layout = Join-Path $buildRoot 'app'
New-Item -ItemType Directory -Path $layout -Force | Out-Null
node (Join-Path $PSScriptRoot 'build.mjs')
tar.exe -xf $runtime -C $layout
Move-Item -LiteralPath (Join-Path $layout 'electron.exe') -Destination (Join-Path $layout 'Metro Game.exe')
$app = Join-Path $layout 'resources/app'
New-Item -ItemType Directory -Path $app -Force | Out-Null
foreach ($file in @('main.cjs', 'preload.cjs', 'save-store.cjs', 'package.json')) {
    Copy-Item -LiteralPath (Join-Path $root "desktop/$file") -Destination $app
}
Copy-Item -LiteralPath (Join-Path $root 'dist') -Destination (Join-Path $app 'game') -Recurse
Write-Output "APP_LAYOUT=$layout"

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = Join-Path $buildRoot 'MetroGamePayload.zip'
[System.IO.Compression.ZipFile]::CreateFromDirectory($layout, $archive, [System.IO.Compression.CompressionLevel]::Optimal, $false)
$compiler = Join-Path ([Environment]::GetFolderPath('Windows')) 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$stagedExe = Join-Path $buildRoot 'Metro Game.exe'
$arguments = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', "/out:$stagedExe",
    "/resource:$archive,MetroGamePayload.zip", '/reference:System.IO.Compression.FileSystem.dll',
    '/reference:System.Windows.Forms.dll', (Join-Path $root 'desktop/Launcher.cs'))
& $compiler @arguments
Move-Item -LiteralPath $stagedExe -Destination $outputFile -Force
[ordered]@{ exe = $outputFile; size = (Get-Item -LiteralPath $outputFile).Length; appLayout = $layout } | ConvertTo-Json
