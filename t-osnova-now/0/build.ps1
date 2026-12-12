# Builds T from the sources in this folder (0) and puts the runnable app
# into the sibling folder 1. The user's userdata_keep folder is left untouched.
# Requires .NET 9 SDK. Run: powershell -ExecutionPolicy Bypass -File build.ps1
# (This file is plain ASCII on purpose: Windows PowerShell 5 misreads UTF-8 without BOM.)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$outDir = Join-Path (Split-Path $root -Parent) '1'
$buildOut = Join-Path $root 'bin\Release\net9.0-windows'

Write-Host "Building T..."
dotnet build (Join-Path $root 'T.csproj') -c Release
if ($LASTEXITCODE -ne 0) { throw "Build failed (exit code $LASTEXITCODE)" }

New-Item -ItemType Directory -Path $outDir -Force | Out-Null

# Application binaries and runtime files.
Get-ChildItem -LiteralPath $buildOut -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $outDir -Recurse -Force
}

# Window icon is loaded at runtime from the application folder.
Copy-Item -LiteralPath (Join-Path $root 'app.ico') -Destination $outDir -Force

# Refresh the web application next to T.exe. userdata_keep is not touched.
$appOut = Join-Path $outDir 'app'
if (Test-Path -LiteralPath $appOut) {
    Remove-Item -LiteralPath $appOut -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $root 'app') -Destination $appOut -Recurse -Force

$exe = Get-Item (Join-Path $outDir 'T.exe')
Write-Host ""
Write-Host ("Done: " + $exe.FullName + "  (" + $exe.LastWriteTime + ")")
