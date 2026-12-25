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

function Complete-SynvoraWizard($wizard, [switch]$PreviewOnly) {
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
}
