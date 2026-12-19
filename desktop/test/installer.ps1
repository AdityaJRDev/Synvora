# Only the disposable Windows CI machine should proceed beyond the folder picker.
param([switch]$PreviewOnly)
$ErrorActionPreference = 'Stop'
if (!$PreviewOnly -and ($env:GITHUB_ACTIONS -ne 'true' -or $env:NEXUS_RUNNER_TYPE -ne 'github-hosted')) {
    throw 'This test installs Nexus and requires a fresh GitHub-hosted Windows runner.'
}

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class NexusWizard {
    [DllImport("user32.dll", EntryPoint="SendMessageW")]
    private static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
    public static void Click(IntPtr button) { SendMessage(button, 0x00F5, IntPtr.Zero, IntPtr.Zero); }
    public static bool Checked(IntPtr box) { return SendMessage(box, 0x00F0, IntPtr.Zero, IntPtr.Zero).ToInt32() == 1; }
}
'@
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$setup = Resolve-Path "release/Nexus-Setup-$version-x64.exe"
$destination = Join-Path ([IO.Path]::GetTempPath()) 'Test Install\Nexus'
$exe = Join-Path $destination 'Nexus.exe'
$startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Nexus.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Nexus.lnk'
if (!$PreviewOnly -and ((Test-Path $startMenu) -or (Test-Path $destination))) { throw 'Expected a clean profile' }

# Only interact with this wizard. Hosted Windows runners use English button labels.
function Wait-NexusControl($label) {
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
    throw "Nexus setup did not show $label"
}

$wizard = Start-Process -FilePath $setup.Path -ArgumentList "/currentuser /D=$destination" -PassThru
try {
    [void](Wait-NexusControl '^Choose Install Location$')
    [void](Wait-NexusControl '^Browse')
    $install = Wait-NexusControl '^Install$'
    Write-Output 'Verified the folder chooser, Browse and Install buttons.'
} finally {
    if ($PreviewOnly -and !$wizard.HasExited) { [void]$wizard.CloseMainWindow() }
}
if ($PreviewOnly) { return }
[NexusWizard]::Click($install)
$launch = Wait-NexusControl '^Run Nexus'
if (![NexusWizard]::Checked($launch)) {
    throw 'Run Nexus must be checked by default'
}
$finish = Wait-NexusControl '^Finish$'
[NexusWizard]::Click($finish)
if (!$wizard.WaitForExit(30000) -or $wizard.ExitCode -ne 0) { throw 'Setup failed to finish' }

$shell = New-Object -ComObject WScript.Shell
foreach ($link in $startMenu, $desktop) {
    if (!(Test-Path $link) -or $shell.CreateShortcut($link).TargetPath -ne $exe) {
        throw "Missing or incorrect shortcut at $link"
    }
}
for ($i = 0; $i -lt 60; $i++) {
    $window = Get-Process -Name Nexus -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $exe -and $_.MainWindowTitle -like 'Nexus*workspace*' -and $_.Responding }
    if ($window) {
        Write-Output "Nexus launched from $exe"
        [void]$window.CloseMainWindow()
        return
    }
    Start-Sleep -Milliseconds 500
}
throw 'Finish did not open a responsive Nexus workspace'
