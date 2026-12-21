param(
  [string]$Version,
  [string]$ExpectedPublisher = "Blak Marigold Pro LLC",
  [switch]$RequireSigned,
  [switch]$CheckInstalled
)

$ErrorActionPreference = "Stop"

. (Join-Path $PSScriptRoot "tools\Resolve-PluginVersion.ps1")
$Version = Resolve-PluginVersion -PluginRoot $PSScriptRoot -Override $Version
Write-Host "Verifying plugin version $Version"

if ($PSVersionTable.PSEdition -eq "Desktop") {
  $securityModule = Join-Path $PSHOME "Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1"
  $utilityModule = Join-Path $PSHOME "Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1"
  Import-Module $securityModule -Force
  Import-Module $utilityModule -Force
}

$installerPath = Join-Path $PSScriptRoot "dist\SplitSheetStudio-Setup-$Version.exe"
$packagedVstBinary = Join-Path $PSScriptRoot "dist\stage\VST3\Split Sheet Studio.vst3\Contents\x86_64-win\Split Sheet Studio.vst3"
$packagedStandalone = Join-Path $PSScriptRoot "dist\stage\Standalone\Split Sheet Studio.exe"
$requiredPaths = @($installerPath, $packagedVstBinary, $packagedStandalone)

foreach ($path in $requiredPaths) {
  if (-not (Test-Path -LiteralPath $path)) {
    throw "Required release artifact is missing: $path"
  }
  if ((Get-Item -LiteralPath $path).Length -le 0) {
    throw "Release artifact is empty: $path"
  }
}

$signatureResults = foreach ($path in $requiredPaths) {
  $signature = Get-AuthenticodeSignature -LiteralPath $path
  $item = Get-Item -LiteralPath $path
  [pscustomobject]@{
    Path = $path
    Signature = $signature.Status.ToString()
    Signer = $signature.SignerCertificate.Subject
    Publisher = if ($signature.SignerCertificate) { $signature.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false) } else { $null }
    Timestamped = [bool]$signature.TimeStamperCertificate
    Sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
    ProductVersion = $item.VersionInfo.ProductVersion
    FileVersion = $item.VersionInfo.FileVersion
  }
}

if ($RequireSigned -and ($signatureResults | Where-Object { $_.Signature -ne 'Valid' -or -not $_.Timestamped -or $_.Publisher -ne $ExpectedPublisher })) {
  throw "Release verification requires valid timestamped signatures from $ExpectedPublisher on every artifact."
}

$installedResult = $null
if ($CheckInstalled) {
  $installedVstBinary = "C:\Program Files\Common Files\VST3\Split Sheet Studio.vst3\Contents\x86_64-win\Split Sheet Studio.vst3"
  $installedStandalone = "C:\Program Files\Blak Marigold Studio\Split Sheet Studio\Split Sheet Studio.exe"
  if (-not (Test-Path -LiteralPath $installedVstBinary)) {
    throw "Installed VST3 binary is missing: $installedVstBinary"
  }
  if (-not (Test-Path -LiteralPath $installedStandalone)) {
    throw "Installed standalone app is missing: $installedStandalone"
  }

  $installedResult = [pscustomobject]@{
    VstPath = $installedVstBinary
    StandalonePath = $installedStandalone
    VstMatchesPackage = (Get-FileHash -LiteralPath $installedVstBinary).Hash -eq (Get-FileHash -LiteralPath $packagedVstBinary).Hash
    StandaloneMatchesPackage = (Get-FileHash -LiteralPath $installedStandalone).Hash -eq (Get-FileHash -LiteralPath $packagedStandalone).Hash
    InstalledVstProductVersion = (Get-Item -LiteralPath $installedVstBinary).VersionInfo.ProductVersion
    InstalledStandaloneProductVersion = (Get-Item -LiteralPath $installedStandalone).VersionInfo.ProductVersion
  }
  if (-not $installedResult.VstMatchesPackage) {
    throw "The installed VST3 does not match the current installer package."
  }
  if (-not $installedResult.StandaloneMatchesPackage) {
    throw "The installed standalone app does not match the current installer package."
  }
}

$versionMismatches = $signatureResults | Where-Object {
  $_.ProductVersion -and ($_.ProductVersion -notlike "$Version*")
}
if ($versionMismatches) {
  throw "One or more release artifacts report an embedded product version that does not match $Version."
}

[pscustomobject]@{
  Version = $Version
  Artifacts = $signatureResults
  Installed = $installedResult
  ReadyForUnsignedTesting = $true
  ReadyForPublicDistribution = -not [bool]($signatureResults | Where-Object { $_.Signature -ne 'Valid' -or -not $_.Timestamped -or $_.Publisher -ne $ExpectedPublisher })
} | ConvertTo-Json -Depth 6
