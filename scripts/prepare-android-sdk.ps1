[CmdletBinding()]
param(
  [string]$SdkRoot,
  [string]$SdkManager
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$properties = Join-Path $projectRoot 'android/local.properties'
if (!$SdkRoot -and (Test-Path -LiteralPath $properties)) {
  $line = Get-Content -LiteralPath $properties | Where-Object { $_ -like 'sdk.dir=*' } | Select-Object -First 1
  if ($line) { $SdkRoot = $line.Substring(8).Replace('\:',':').Replace('\\','\') }
}
if (!$SdkRoot) { $SdkRoot = $env:ANDROID_HOME }
if (!$SdkRoot) { $SdkRoot = $env:ANDROID_SDK_ROOT }
if (!$SdkRoot) { $SdkRoot = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
if (!$SdkManager) {
  $preferred = Join-Path $SdkRoot 'cmdline-tools/latest/bin/sdkmanager.bat'
  if (Test-Path -LiteralPath $preferred) { $SdkManager = $preferred }
  elseif (Test-Path -LiteralPath (Join-Path $SdkRoot 'cmdline-tools')) {
    $SdkManager = (Get-ChildItem -Path (Join-Path $SdkRoot 'cmdline-tools/*/bin/sdkmanager.bat') -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
  }
}
if (!$SdkManager) { $SdkManager = (Get-Command sdkmanager -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
$components = [ordered]@{
  'platforms;android-36' = 'platforms/android-36/android.jar'
  'build-tools;35.0.0' = 'build-tools/35.0.0/aapt2.exe'
  'ndk;26.1.10909125' = 'ndk/26.1.10909125/source.properties'
}
$missing = @($components.Keys | Where-Object { !(Test-Path -LiteralPath (Join-Path $SdkRoot $components[$_])) })
if ($missing.Count) {
  if (!$SdkManager -or !(Test-Path -LiteralPath $SdkManager)) { throw 'Specify -SdkManager with the full path of sdkmanager.bat.' }
  Write-Host "SDK: $SdkRoot"
  Write-Host "Missing: $($missing -join ', ')"
  # Let the developer review and respond to license prompts in the terminal.
  & $SdkManager "--sdk_root=$SdkRoot" @missing
  if ($LASTEXITCODE) { throw "SDK manager returned $LASTEXITCODE" }
}
foreach ($key in $components.Keys) {
  if (!(Test-Path -LiteralPath (Join-Path $SdkRoot $components[$key]))) { throw "Missing $key. Review the SDK license or check the package download." }
}
Write-Host "Android components available: $SdkRoot"
