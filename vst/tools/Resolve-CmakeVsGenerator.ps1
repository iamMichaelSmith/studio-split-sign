function Resolve-CmakeVsGenerator {
  param(
    [string]$Override = $env:SPLIT_SHEET_CMAKE_GENERATOR
  )

  if (-not [string]::IsNullOrWhiteSpace($Override)) {
    return $Override.Trim()
  }

  $candidates = [System.Collections.Generic.List[string]]::new()
  $vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
  if (Test-Path -LiteralPath $vswhere) {
    $productLine = (& $vswhere -latest -products * `
      -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 `
      -property catalog_productLineVersion 2>$null | Select-Object -First 1)
    $installationVersion = (& $vswhere -latest -products * `
      -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 `
      -property installationVersion 2>$null | Select-Object -First 1)

    switch -Regex ("$productLine") {
      '^2026$' { $candidates.Add("Visual Studio 18 2026") }
      '^2022$' { $candidates.Add("Visual Studio 17 2022") }
      '^2019$' { $candidates.Add("Visual Studio 16 2019") }
    }

    if ($installationVersion -match '^(\d+)\.') {
      switch ($Matches[1]) {
        '18' { $candidates.Add("Visual Studio 18 2026") }
        '17' { $candidates.Add("Visual Studio 17 2022") }
        '16' { $candidates.Add("Visual Studio 16 2019") }
      }
    }
  }

  foreach ($fallback in @(
    "Visual Studio 18 2026",
    "Visual Studio 17 2022",
    "Visual Studio 16 2019"
  )) {
    if (-not $candidates.Contains($fallback)) {
      $candidates.Add($fallback)
    }
  }

  return ($candidates | Select-Object -First 1)
}
