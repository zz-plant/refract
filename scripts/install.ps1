# Install the Refract standalone binary for Windows x64.
#
#   irm https://raw.githubusercontent.com/zz-plant/refract/main/scripts/install.ps1 | iex
#   $env:REFRACT_VERSION = "0.15.0"; .\scripts\install.ps1
#
# Environment: REFRACT_VERSION, REFRACT_INSTALL_DIR, REFRACT_REPO.
$ErrorActionPreference = "Stop"
$Version = if ($env:REFRACT_VERSION) { $env:REFRACT_VERSION } else { "latest" }
$InstallDir = if ($env:REFRACT_INSTALL_DIR) { $env:REFRACT_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "Programs\refract\bin" }
$Repo = if ($env:REFRACT_REPO) { $env:REFRACT_REPO } else { "zz-plant/refract" }
$artifact = "refract-windows-x64.exe"

if ($Version -eq "latest") {
    $base = "https://github.com/$Repo/releases/latest/download"
} else {
    $tag = "v" + $Version.TrimStart("v")
    $base = "https://github.com/$Repo/releases/download/$tag"
}

$tmp = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("refract-install-" + [guid]::NewGuid()))
try {
    Write-Host "Downloading $artifact ($Version)..."
    Invoke-WebRequest -Uri "$base/$artifact" -OutFile (Join-Path $tmp $artifact)
    Invoke-WebRequest -Uri "$base/SHA256SUMS" -OutFile (Join-Path $tmp "SHA256SUMS")

    $line = Get-Content (Join-Path $tmp "SHA256SUMS") | Where-Object { ($_ -split "\s+")[1] -eq $artifact } | Select-Object -First 1
    if (-not $line) { throw "No checksum for $artifact in SHA256SUMS" }
    $expected = ($line -split "\s+")[0].ToLower()
    $actual = (Get-FileHash -Algorithm SHA256 -Path (Join-Path $tmp $artifact)).Hash.ToLower()
    if ($expected -ne $actual) { throw "Checksum mismatch for ${artifact}: expected $expected, got $actual" }

    New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
    $destination = Join-Path $InstallDir "refract.exe"
    Copy-Item -Force -Path (Join-Path $tmp $artifact) -Destination $destination
    Write-Host "Installed $destination"
    & $destination --version
    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if (($userPath -split ";") -notcontains $InstallDir) {
        Write-Host "Add $InstallDir to your PATH to run 'refract' from anywhere."
    }
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
