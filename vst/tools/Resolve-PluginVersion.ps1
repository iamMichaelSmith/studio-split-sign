function Resolve-PluginVersion {
  param(
    [Parameter(Mandatory = $true)]
    [string]$PluginRoot,
    [string]$Override
  )

  if (-not [string]::IsNullOrWhiteSpace($Override)) {
    return $Override.Trim()
  }

  $cmakeListsPath = Join-Path $PluginRoot "CMakeLists.txt"
  if (-not (Test-Path -LiteralPath $cmakeListsPath)) {
    throw "CMakeLists.txt was not found at $cmakeListsPath"
  }

  $content = Get-Content -LiteralPath $cmakeListsPath -Raw
  $match = [regex]::Match(
    $content,
    'project\s*\(\s*SplitSheetStudioVST\s+VERSION\s+([0-9]+(?:\.[0-9]+)+)',
    [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
  )

  if (-not $match.Success) {
    throw "Could not parse project VERSION from $cmakeListsPath"
  }

  return $match.Groups[1].Value
}
