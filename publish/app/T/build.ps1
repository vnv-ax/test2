# Build T from the sources in folder 0.
# Output goes to 0\publish; the running app in ..\TETRAD is not touched.
# Requires .NET 9 SDK (tested with 9.0.203).

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$publish = Join-Path $root 'publish'

dotnet publish (Join-Path $root 'src\T.csproj') `
    -c Release `
    -r win-x64 `
    --self-contained false `
    -o $publish

Write-Host ""
Write-Host "Done: $publish"
Write-Host "To update the app copy publish\* to C:\AI\Opencode\TETRAD\"
Write-Host "(publish\app over TETRAD\app; exe/dll to the TETRAD root)."
