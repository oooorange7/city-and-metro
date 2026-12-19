param(
    [string] $OutputApk = (Join-Path $PSScriptRoot '..\Metro Game.apk'),
    [switch] $SkipWebBuild,
    [switch] $Online
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

$androidDir = $PSScriptRoot
$metroRoot = (Resolve-Path (Join-Path $androidDir '..')).Path
$gameDir = Join-Path $metroRoot 'game'
$distDir = Join-Path $gameDir 'dist'
$assetsGameDir = Join-Path $androidDir 'app\src\main\assets\game'
$outputFile = [System.IO.Path]::GetFullPath($OutputApk)

# Reuse existing local Android toolchain in workspace.
$toolDir = (Resolve-Path (Join-Path $metroRoot '..\.qin-build-tools')).Path
$jdkDir = (Get-ChildItem -LiteralPath (Join-Path $toolDir 'jdk') -Directory | Select-Object -First 1).FullName
if (-not $jdkDir) { throw "JDK not found under $toolDir\jdk" }

$env:JAVA_HOME = $jdkDir
$env:ANDROID_HOME = Join-Path $toolDir 'sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:GRADLE_USER_HOME = Join-Path $toolDir 'gradle-cache'
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"

$tmpDir = Join-Path $androidDir '.tmp'
New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
$env:TEMP = $tmpDir
$env:TMP = $tmpDir
$env:JAVA_TOOL_OPTIONS = "-Djava.io.tmpdir=$tmpDir -Djdk.net.unixdomain.tmpdir=$tmpDir -Djava.net.preferIPv4Stack=true"
foreach ($proxyName in @('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY')) {
    Remove-Item -LiteralPath "Env:$proxyName" -ErrorAction SilentlyContinue
}

# 1. Build & verify web dist cleanly (does not touch game sources).
if (-not $SkipWebBuild) {
    Write-Host '[1/4] Building and verifying metro_game/game/dist...'
    node (Join-Path $gameDir 'scripts\build.mjs')
}

# 2. Sync dist into Android assets/game and inject Android bridge into packaged index.html only.
Write-Host '[2/4] Syncing game assets into Android APK staging...'
if (Test-Path -LiteralPath $assetsGameDir) {
    Remove-Item -LiteralPath $assetsGameDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $assetsGameDir | Out-Null
Copy-Item -Path (Join-Path $distDir '*') -Destination $assetsGameDir -Recurse -Force
foreach ($skip in @('_headers', '404.html')) {
    $skipPath = Join-Path $assetsGameDir $skip
    if (Test-Path -LiteralPath $skipPath) { Remove-Item -LiteralPath $skipPath -Force }
}

$indexPath = Join-Path $assetsGameDir 'index.html'
$html = [System.IO.File]::ReadAllText($indexPath, [System.Text.Encoding]::UTF8)

if ($html -notmatch 'android-bridge-pre\.js') {
    $html = $html -replace '(<meta name="viewport"[^>]*>)', "`$1`n  <script src=`"../android/android-bridge-pre.js`"></script>"
}
if ($html -notmatch 'android-bridge\.css') {
    $html = $html -replace '(</head>)', "  <link rel=`"stylesheet`" href=`"../android/android-bridge.css`">`n`$1"
}
if ($html -notmatch 'android-bridge-post\.js') {
    $html = $html -replace '(<script src="js/main\.js"></script>)', "`$1`n  <script src=`"../android/android-bridge-post.js`"></script>"
}
[System.IO.File]::WriteAllText($indexPath, $html, (New-Object System.Text.UTF8Encoding($false)))

# 3. Ensure local release signing keystore exists.
Write-Host '[3/4] Preparing release signing keystore...'
$signingDir = Join-Path $androidDir 'signing'
New-Item -ItemType Directory -Force -Path $signingDir | Out-Null
$signingSecretFile = Join-Path $signingDir 'metro-local-release.json'
if (-not (Test-Path -LiteralPath $signingSecretFile)) {
    $secretBytes = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($secretBytes)
    $rng.Dispose()
    @{
        Password = [Convert]::ToBase64String($secretBytes)
        Alias    = 'metro-game-release'
    } | ConvertTo-Json | Set-Content -LiteralPath $signingSecretFile -Encoding UTF8
}
$signingSecret = Get-Content -Raw -LiteralPath $signingSecretFile | ConvertFrom-Json
$env:METRO_SIGNING_STORE_FILE = Join-Path $signingDir 'metro-local-release.p12'
$env:METRO_SIGNING_STORE_PASSWORD = $signingSecret.Password
$env:METRO_SIGNING_KEY_PASSWORD = $signingSecret.Password
$env:METRO_SIGNING_KEY_ALIAS = $signingSecret.Alias

if (-not (Test-Path -LiteralPath $env:METRO_SIGNING_STORE_FILE)) {
    & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair `
        -storetype PKCS12 `
        -keystore $env:METRO_SIGNING_STORE_FILE `
        -alias $env:METRO_SIGNING_KEY_ALIAS `
        -storepass:env METRO_SIGNING_STORE_PASSWORD `
        -keypass:env METRO_SIGNING_KEY_PASSWORD `
        -keyalg RSA -keysize 3072 -validity 10000 `
        -dname 'CN=Metro Game Community Android' -noprompt
    if ($LASTEXITCODE -ne 0) { throw 'Release keystore generation failed' }
}

[System.IO.File]::WriteAllText(
    (Join-Path $androidDir 'local.properties'),
    "sdk.dir=$($env:ANDROID_HOME -replace '\\', '/')`n",
    (New-Object System.Text.UTF8Encoding($false))
)

# 4. Run JVM unit tests and build signed Release APK.
Write-Host '[4/4] Running unit tests and building Release APK...'
$gradleBat = Join-Path $toolDir 'gradle-8.14.3\bin\gradle.bat'
$gradleArgs = @('--no-daemon', '--max-workers=2', '--console=plain')
if (-not $Online) { $gradleArgs += '--offline' }
$gradleArgs += @('testReleaseUnitTest', 'assembleRelease')

Push-Location $androidDir
try {
    & $gradleBat @gradleArgs
    if ($LASTEXITCODE -ne 0) { throw "Gradle build failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

$builtApk = Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path -LiteralPath $builtApk)) {
    throw "Expected APK not found at $builtApk"
}
Copy-Item -LiteralPath $builtApk -Destination $outputFile -Force

# Verify APK signature with apksigner from build-tools.
$apksigner = Join-Path $env:ANDROID_HOME 'build-tools\35.0.0\apksigner.bat'
if (Test-Path -LiteralPath $apksigner) {
    & $apksigner verify --print-certs $outputFile | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed' }
}

$apkInfo = Get-Item -LiteralPath $outputFile
$sha256 = (Get-FileHash -LiteralPath $outputFile -Algorithm SHA256).Hash
[ordered]@{
    apk    = $outputFile
    sizeMB = [Math]::Round($apkInfo.Length / 1MB, 2)
    bytes  = $apkInfo.Length
    sha256 = $sha256
} | ConvertTo-Json
