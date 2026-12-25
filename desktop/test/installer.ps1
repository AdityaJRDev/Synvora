# Only the disposable Windows CI machine should proceed beyond the folder picker.
param([switch]$PreviewOnly)
$ErrorActionPreference = 'Stop'
if (!$PreviewOnly -and ($env:GITHUB_ACTIONS -ne 'true' -or $env:SYNVORA_RUNNER_TYPE -ne 'github-hosted')) {
    throw 'This test installs Synvora and requires a fresh GitHub-hosted Windows runner.'
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SynvoraWizard {
    [DllImport("user32.dll", EntryPoint="SendMessageW")]
    private static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
    public static void Click(IntPtr button) { SendMessage(button, 0x00F5, IntPtr.Zero, IntPtr.Zero); }
    public static bool Checked(IntPtr box) { return SendMessage(box, 0x00F0, IntPtr.Zero, IntPtr.Zero).ToInt32() == 1; }
}
'@
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$setup = Resolve-Path "release/Synvora-Setup-$version-x64.exe"
$destination = Join-Path ([IO.Path]::GetTempPath()) 'Test Install\Synvora'
$exe = Join-Path $destination 'Synvora.exe'
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Synvora.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Synvora.lnk'
if (!$PreviewOnly -and ((Test-Path $startMenu) -or (Test-Path $desktop) -or (Test-Path $destination))) {
    throw 'Expected a clean profile'
}

# Only interact with this wizard. Hosted Windows runners use English button labels.
function Wait-SynvoraControl($label) {
    $deadline = (Get-Date).AddSeconds(90)
    do {
        Start-Sleep -Milliseconds 300
        $wizard.Refresh()
        if ($wizard.HasExited) { throw "Setup exited before $label" }
        if ($wizard.MainWindowHandle -eq [IntPtr]::Zero) { continue }
        $window = [Windows.Automation.AutomationElement]::FromHandle($wizard.MainWindowHandle)
        $controls = $window.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        foreach ($control in $controls) {
            $info = $control.Current
            if ($info.NativeWindowHandle -and $info.IsEnabled -and !$info.IsOffscreen -and
                ($info.Name -replace '&','') -match $label) {
                return [IntPtr]$info.NativeWindowHandle
            }
        }
    } while ((Get-Date) -lt $deadline)
    throw "Synvora setup did not show $label"
}

$wizard = Start-Process -FilePath $setup.Path -ArgumentList "/currentuser /D=$destination" -PassThru
try {
    [void](Wait-SynvoraControl '^Choose Install Location$')
    [void](Wait-SynvoraControl '^Browse')
    $install = Wait-SynvoraControl '^Install$'
    Write-Output 'Verified the folder chooser, Browse and Install buttons.'
} finally {
    if ($PreviewOnly -and !$wizard.HasExited) { [void]$wizard.CloseMainWindow() }
}
if ($PreviewOnly) { return }
[SynvoraWizard]::Click($install)
$launch = Wait-SynvoraControl '^Run Synvora'
if (![SynvoraWizard]::Checked($launch)) {
    throw 'Run Synvora must be checked by default'
}
$finish = Wait-SynvoraControl '^Finish$'
[SynvoraWizard]::Click($finish)
if (!$wizard.WaitForExit(30000) -or $wizard.ExitCode -ne 0) { throw 'Setup failed to finish' }

$shell = New-Object -ComObject WScript.Shell
foreach ($link in $startMenu, $desktop) {
    if (!(Test-Path $link) -or $shell.CreateShortcut($link).TargetPath -ne $exe) {
        throw "Missing or incorrect shortcut at $link"
    }
}
foreach ($file in 'Synvora.exe','resources/app.asar','resources/synvora-install.json') {
    $built = Get-FileHash -LiteralPath (Join-Path 'release/win-unpacked' $file)
    $installed = Get-FileHash -LiteralPath (Join-Path $destination $file)
    if ($installed.Hash -ne $built.Hash) { throw "Installed file did not match the build: $file" }
}

function Test-SynvoraLaunch($source) {
    for ($i = 0; $i -lt 60; $i++) {
        $window = Get-Process -Name Synvora -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq $exe -and $_.MainWindowTitle -like 'Synvora*workspace*' -and $_.Responding } |
            Select-Object -First 1
        if ($window) {
            Write-Output "$source opened a responsive Synvora workspace"
            if (!$window.CloseMainWindow() -or !$window.WaitForExit(15000)) { throw 'Synvora failed to close' }
            return
        }
        Start-Sleep -Milliseconds 500
    }
    throw "$source did not open a responsive Synvora workspace"
}
Test-SynvoraLaunch 'Finish'
# Launch the interactive shortcuts normally. A hidden window cannot pass the
# visible workspace check and does not reproduce a user's shortcut launch.
Start-Process -FilePath $startMenu -WindowStyle Normal
Test-SynvoraLaunch 'Start menu shortcut'
Start-Process -FilePath $desktop -WindowStyle Normal
Test-SynvoraLaunch 'Desktop shortcut'

# Exercise removal on this disposable runner only. Preserve the local library.
$library = Join-Path $env:APPDATA 'Synvora\Libraries\Synvora.sqlite'
if (!(Test-Path -LiteralPath $library)) { throw 'First launch did not create the local library' }
$before = Get-FileHash -LiteralPath $library
$uninstaller = Join-Path $destination 'Uninstall Synvora.exe'
$remove = Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
if ($remove.ExitCode -ne 0) { throw 'Uninstall failed' }
foreach ($file in $exe, $desktop, $startMenu) {
    if (Test-Path -LiteralPath $file) { throw "Uninstall left $file behind" }
}
if ((Get-FileHash -LiteralPath $library).Hash -ne $before.Hash) { throw 'Uninstall changed the library' }
Write-Output 'Uninstall removed both shortcuts and the application, and preserved the library.'

# Keep each older application on its own test profile, away from the default library.
function Install-SynvoraFixture($installer, $mode, $fromVersion) {
    $process = Start-Process -FilePath $installer -ArgumentList "/S /currentuser /D=$destination" -WindowStyle Hidden -PassThru -Wait
    if ($process.ExitCode -ne 0) { throw "Setup failed during $mode" }
    foreach ($link in $startMenu, $desktop) {
        if (!(Test-Path $link) -or $shell.CreateShortcut($link).TargetPath -ne $exe) {
            throw "Shortcut missing or incorrect during $mode"
        }
    }
    node desktop/test/installed.cjs $exe $mode $fromVersion
    if ($LASTEXITCODE -ne 0) { throw "Installed application failed to $mode the project" }
}
$baselines = Get-Content -Raw (Join-Path $PSScriptRoot 'baselines.json') | ConvertFrom-Json
foreach ($baseline in $baselines.PSObject.Properties) {
    $fromVersion = $baseline.Name
    $fileName = "Synvora-Setup-$fromVersion-x64.exe"
    $previous = Join-Path $env:RUNNER_TEMP $fileName
    Invoke-WebRequest -Uri "https://github.com/AdityaJRDev/Synvora/releases/download/v$fromVersion/$fileName" -OutFile $previous
    if ((Get-FileHash -LiteralPath $previous).Hash -ne $baseline.Value) {
        throw "Unexpected v$fromVersion installer digest"
    }
    Install-SynvoraFixture $previous 'seed' $fromVersion
    foreach ($phase in 'upgrade', 'reinstall') {
        Install-SynvoraFixture $setup.Path 'verify' $fromVersion
        Write-Output "Verified project and chat after $phase from v$fromVersion to v$version."
        $remove = Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
        if ($remove.ExitCode -ne 0 -or (Test-Path -LiteralPath $exe)) { throw "Uninstall failed after $phase" }
    }
}
