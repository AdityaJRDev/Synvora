# Compare installation results with files inside the pinned public installer.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:SYNVORA_RUNNER_TYPE -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'This test requires a disposable GitHub-hosted Windows runner.'
}
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
if ($version -notmatch '\A\d+\.\d+\.\d+(-[\w.-]+)?\z') { throw 'Invalid package version' }
$expected = $env:SYNVORA_EXPECTED_SHA256
if ($expected -notmatch '\A[0-9a-f]{64}\z') { throw 'Provide the SHA-256 from the reviewed local installer' }
$file = "Synvora-Setup-$version-x64.exe"
$url = "https://github.com/AdityaJRDev/Synvora/releases/download/v$version/$file"
$out = New-Item -ItemType Directory -Path 'release'
$setup = Join-Path $out.FullName $file
Invoke-WebRequest -Uri "$url.sha256" -OutFile "$setup.sha256"
if ((Get-Content -Raw -LiteralPath "$setup.sha256").Trim() -ne "$expected  $file") {
    throw 'Published checksum does not match the reviewed release'
}
Invoke-WebRequest -Uri $url -OutFile $setup
if ((Get-FileHash -LiteralPath $setup).Hash -ne $expected) { throw 'Unexpected installer digest' }
Write-Output "Verified $file SHA-256 $expected"
$payload = Join-Path $out.FullName 'win-unpacked'
& 7z x -bd -y $setup "-o$($out.FullName)" '$PLUGINSDIR\app-64.7z'
if ($LASTEXITCODE -ne 0) { throw 'Installer extraction failed' }
& 7z x -bd -y (Join-Path $out.FullName '$PLUGINSDIR\app-64.7z') "-o$payload" 'Synvora.exe' 'resources/app.asar' 'resources/synvora-install.json'
if ($LASTEXITCODE -ne 0) { throw 'Application extraction failed' }
$manifest = Get-Content -Raw -LiteralPath (Join-Path $payload 'resources/synvora-install.json') | ConvertFrom-Json
if ($manifest.version -ne $version) { throw 'Wrong embedded version' }
