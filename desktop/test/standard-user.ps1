# Runs on a disposable GitHub-hosted Windows VM only. No credentials are stored.
param([string]$StudentSid, [string]$ExpectedHash, [string]$ExpectedAppHash, [switch]$UseWizard)
$ErrorActionPreference = 'Stop'

if ($StudentSid) {
    # The hidden process reports a failing line number without logging profile data.
    trap { exit (1000 + $_.InvocationInfo.ScriptLineNumber) }
    # Resolve paths in the new logon session, never from the runner's environment.
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if ($identity.User.Value -ne $StudentSid -or $identity.Name -notmatch '\\Synvora[0-9a-f]{8}$' -or
        $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Expected the disposable standard user'
    }
    # Start-Process may inherit the runner's environment. Use the SID's own profile
    # in this process and its children, including setup's extraction directory.
    $profileKey = "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$StudentSid"
    $env:USERPROFILE = Get-ItemPropertyValue -LiteralPath $profileKey -Name ProfileImagePath
    $env:USERNAME = $identity.Name.Split('\')[-1]
    if ((Split-Path -Leaf $env:USERPROFILE) -ne $env:USERNAME) { throw 'Unexpected profile path' }
    $env:APPDATA = Join-Path $env:USERPROFILE 'AppData\Roaming'
    $env:LOCALAPPDATA = Join-Path $env:USERPROFILE 'AppData\Local'
    $env:TEMP = Join-Path $env:LOCALAPPDATA 'Temp'
    $env:TMP = $env:TEMP
    $folder = $env:LOCALAPPDATA
    $roaming = $env:APPDATA
    $install = Join-Path $folder 'Programs\Synvora Student'
    $exe = Join-Path $install 'Synvora.exe'
    $library = Join-Path $roaming 'Synvora\Libraries\Synvora.sqlite'
    # Explorer has never started in this logon. Initialize the empty shell folders
    # Windows would normally create on the first interactive sign-in.
    $programs = Join-Path $roaming 'Microsoft\Windows\Start Menu\Programs'
    $desktopDir = Join-Path $env:USERPROFILE 'Desktop'
    foreach ($directory in $programs, $desktopDir, $env:TEMP) {
        [void][IO.Directory]::CreateDirectory($directory)
    }
    $start = Join-Path $programs 'Synvora.lnk'
    $desktop = Join-Path $desktopDir 'Synvora.lnk'
    foreach ($item in $install, $library, $start, $desktop) {
        if (Test-Path -LiteralPath $item) { throw 'Expected an empty profile' }
    }
    $setup = Join-Path $PSScriptRoot 'Synvora-Setup.exe'
    if ((Get-FileHash -LiteralPath $setup).Hash -ne $ExpectedHash) {
        throw 'Staged installer differs from the current build'
    }
    $env:Path = "$env:SystemRoot\System32;$env:SystemRoot"
    if ($UseWizard) {
        . (Join-Path $PSScriptRoot 'wizard.ps1')
        $process = Start-Process -FilePath $setup -ArgumentList "/currentuser /D=$install" -WindowStyle Normal -PassThru
        Complete-SynvoraWizard $process
    } else {
        $process = Start-Process -FilePath $setup -ArgumentList "/S /currentuser /D=$install" -WindowStyle Hidden -PassThru -Wait
    }
    if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $exe)) { throw 'Per-user installation failed' }
    if ((Get-FileHash -LiteralPath (Join-Path $install 'resources/app.asar')).Hash -ne $ExpectedAppHash) {
        throw 'Installed application differs from the current build'
    }

    function Test-StudentWindow {
        $window = $null
        for ($attempt = 0; $attempt -lt 60 -and !$window; $attempt++) {
            Start-Sleep -Milliseconds 500
            $window = Get-Process -Name Synvora -ErrorAction SilentlyContinue |
                Where-Object { $_.Path -eq $exe -and $_.Responding -and $_.MainWindowTitle -like 'Synvora*workspace*' } |
                Select-Object -First 1
        }
        if (!$window) { throw 'No responsive standard-user window' }
        if (!$window.CloseMainWindow() -or !$window.WaitForExit(15000)) { throw 'Failed to close window' }
        for ($i = 0; $i -lt 30; $i++) {
            if (!(Get-Process -Name Synvora -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })) { return }
            Start-Sleep -Milliseconds 500
        }
        throw 'A Synvora process stayed open after closing the window'
    }
    if ($UseWizard) { Test-StudentWindow }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($link in $start, $desktop) {
        if (!(Test-Path -LiteralPath $link) -or $shell.CreateShortcut($link).TargetPath -ne $exe) {
            throw 'Missing or incorrect shortcut for standard user'
        }
        Start-Process -FilePath $link -WindowStyle Normal
        Test-StudentWindow
    }
    $before = (Get-FileHash -LiteralPath $library).Hash
    $uninstaller = Join-Path $install 'Uninstall Synvora.exe'
    $process = Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw 'Per-user uninstall failed' }
    foreach ($item in $exe, $start, $desktop) {
        if (Test-Path -LiteralPath $item) { throw 'Uninstall left executable or shortcut' }
    }
    if ((Get-FileHash -LiteralPath $library).Hash -ne $before) { throw 'Uninstall changed the library' }
    exit 0
}

if ($env:GITHUB_ACTIONS -ne 'true' -or $env:SYNVORA_RUNNER_TYPE -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'This test requires a disposable GitHub-hosted Windows runner.'
}
$name = 'Synvora' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$staging = New-Item -ItemType Directory -Path (Join-Path $env:PUBLIC $name)
Copy-Item -LiteralPath $PSCommandPath -Destination $staging.FullName
if ($UseWizard) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'wizard.ps1') -Destination $staging.FullName
}
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$build = Resolve-Path "release/Synvora-Setup-$version-x64.exe"
$digest = (Get-FileHash -LiteralPath $build.Path).Hash
$appDigest = (Get-FileHash -LiteralPath 'release/win-unpacked/resources/app.asar').Hash
Copy-Item -LiteralPath $build.Path -Destination (Join-Path $staging.FullName 'Synvora-Setup.exe')
$password = ConvertTo-SecureString ([guid]::NewGuid().ToString('N') + 'aA!7') -AsPlainText -Force
$account = New-LocalUser -Name $name -Password $password
try {
    $users = Get-LocalGroup -SID 'S-1-5-32-545'
    if (!(Get-LocalGroupMember -Group $users | Where-Object { $_.SID -eq $account.SID })) {
        Add-LocalGroupMember -Group $users -Member $account
    }
    $credential = [PSCredential]::new(".\$name", $password)
    $arguments = "-NoProfile -NonInteractive -File standard-user.ps1 -StudentSid $($account.SID.Value) -ExpectedHash $digest -ExpectedAppHash $appDigest"
    if ($UseWizard) { $arguments += ' -UseWizard' }
    $child = Start-Process -FilePath (Join-Path $PSHOME 'pwsh.exe') -Credential $credential -LoadUserProfile -WorkingDirectory $staging.FullName -WindowStyle Hidden -ArgumentList $arguments -PassThru -Wait
    if ($child.ExitCode -ge 1000 -and $child.ExitCode -lt 1200) {
        Write-Output "::error file=desktop/test/standard-user.ps1,line=$($child.ExitCode - 1000)::Standard-user verification failed at line $($child.ExitCode - 1000)"
        throw "Standard-user verification failed at script line $($child.ExitCode - 1000)"
    }
    if ($child.ExitCode -ne 0) { throw "Standard-user verification failed ($($child.ExitCode))" }
    Write-Output "Synvora $version passed standard-user setup, both shortcut launches, uninstall and library retention."
} finally {
    Remove-LocalUser -SID $account.SID
    $password.Dispose()
}
