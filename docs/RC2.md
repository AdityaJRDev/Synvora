# Synvora v1.0.0-rc.2 — Windows upgrades and recovery

*A new space to build together.*

This pre-release is for students and small teams testing Synvora on Windows x64 or in a browser. Local editing, preview, backups and sharing over an existing private connection require no subscription.

## Changes since RC1

- Pressing Escape after typing in Help closes the dialog and returns focus to the control that opened it.
- Windows tests now check the current build under a standard account and exercise upgrades from both v0.9.0-beta.1 and RC1. They check shortcut launches, uninstall, reinstall and retention of saved work.
- Recovery tests interrupt the editor after a draft reaches local storage. They check recovery into a separate project and restoration of an older backup into a separate library.
- Collaboration tests cover five clients, concurrent edits, a disconnected host and interrupted connections. Keyboard tests cover a small viewport, reduced motion, forced colors and slower CPU settings.
- A version check catches mismatches between the desktop, server and browser packages before release.

## Try the candidate

1. Finish syncing, save files and export any unsynced work. In **Libraries**, choose **Save backup** for each library and keep the copies outside the installation folder. Close Synvora.
2. Compare the SHA-256 of `Synvora-Setup-1.0.0-rc.2-x64.exe` with the maintainer's checksum. The installer is unsigned. Follow your device policy. The [browser build](../README.md) is another option.
3. Follow the [Windows guide](DESKTOP.md#use-the-windows-build). Check the Start menu, reopen your project and confirm saved text, history and chat. If an upgrade fails, keep the original library untouched. Test a copy of the pre-upgrade backup in a separate library with the previous version.
4. Use RC2 on both computers and start a fresh [private team session](TEAMS.md). Separate homes require an existing approved private route. Keep the local web port off the public internet.

## Before Stable

Use a [field sheet](FIELD-TRIALS.md) for each trial. Two physical computers on campus and in separate homes, interactive Windows installation without development tools, and a first-time student using assistive technology on modest hardware still need verification. Check the [release criteria](STABLE-READINESS.md#remaining-release-gates) before promoting any build.

Report reproducible issues with the version, OS, steps and expected and actual results. Omit personal data, projects, invitations and backups. Follow the [security policy](../SECURITY.md) for sensitive reports.
