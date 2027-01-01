# Synvora Desktop 2.0 Release Candidate 1

**Windows x64 · Pre-release · ISC**

Read the [RC1 guide](V2-RC1.md) before upgrading. Keep a separate pre-upgrade backup for use with older versions.

The desktop app packages its own UI, Node runtime, QuickJS worker and SQLite database. It runs on one computer without a paid service, cloud account or internet connection after installation. The browser edition still works independently.

![Synvora Desktop welcome screen and local library controls](desktop-home.png)

## Use the Windows build

1. Obtain the installer and checksum from a trusted maintainer or build them locally. This preview has no code-signing certificate. If Windows or your organization blocks unsigned applications, use the source-based browser version on an approved device. A checksum checks file integrity. It cannot authenticate the publisher on its own.
2. If upgrading, first save all files and use **Libraries → Save backup**, then close Synvora. Run `Synvora-Setup-2.0.0-rc.1-x64.exe`. Choose your Windows account if asked, then accept the suggested folder or browse to a dedicated folder such as `D:\Apps\Synvora`. Keep the installation separate from your source code and personal files. Click **Install**, leave **Run Synvora** checked and click **Finish**. You do not need Node, npm, Docker, MongoDB, Python or a terminal. For [source control](GIT.md), install Git for Windows with Git Credential Manager and restart Synvora. For private pull requests and GitHub review actions also install GitHub CLI and sign in with `gh auth login`.
3. Select **Continue on this device** to use a shared, password-free profile on this Windows account. Or choose **Sign in or create a local account** for a named workspace identity. These identities do not prevent someone with access to the Windows account from copying the library.
4. Open **Campus events → Preview** for a [live website](PROJECTS.md), or **Quiz scorer** for a single script. Ctrl+S saves the active file. Ctrl+Enter saves and runs a standalone script. The console handles synchronous JavaScript and has no Node or browser APIs.
5. **Import source** creates a workspace from a supported UTF-8 file up to 64,000 characters. The import does not execute the code or modify the source. Review it before running. **Export JavaScript** saves a copy of the current editor text, including unsaved edits, under a new filename. It excludes chat and accounts.
6. **New window** opens a separate sign-in session on the same computer. To test collaboration, create a second named account, add its email with **Invite** in the first window and refresh the second account's workspace list. Both windows can now share code, messages and results. Opening Synvora again from Windows focuses the existing app.

### If setup closes and no window appears

At startup, a packaged build checks the version and contents of key service files, the HTML entry point and bundled assets before opening the library. See **Libraries** for the number checked. If a check fails, close Synvora and reinstall the same release from a trusted installer. Keep the library folder intact. The file check detects incomplete copies and mixed builds. It cannot authenticate an unsigned installer.

Double-click **Synvora** on the desktop or open **Start → All apps → Synvora**. If Windows Search does not show it, press Win+R, enter `shell:programs` and open **Synvora** there. You can also open `Synvora.exe` inside the folder you chose.

### Upgrading from Nexus

Save your work, back up the library and close the old application before running Synvora setup. Synvora retains the original Windows installer identity. On first launch, if there is no Synvora library, it checks the previous profile under `%APPDATA%\Nexus\Libraries` and uses that profile in place. Its existing filenames and selected library stay intact. New profiles use `Synvora.sqlite`. If both profiles already exist, Synvora prefers its own. Use **Libraries → Import a copy** to bring in an older backup separately.

### Back up and recover

From the welcome screen or dashboard, open **Libraries**. The active file and its directory are shown there. Libraries live under the current user's application data in a Libraries folder, separate from the executable and developer checkout.

- **Save backup** creates a consistent SQLite snapshot of the active library. Use a new filename. This includes all local profiles, password hashes, memberships, saved code, retained project history, layouts and chat. Keep the backup private. Local recovery drafts and terminal output are excluded. See [draft recovery](RECOVERY.md).
- **Import a copy** validates a Synvora SQLite database and creates another independent library. Close other Synvora windows and click **Open** beside the imported name. Confirm restart, then sign in using the account from that library. The previous library remains available in the same menu.
- **Move from v0.1** by saving edits, stopping the old browser server and keeping a separate backup of the entire `backend/data` folder. Choose its `nexus.sqlite` file in **Import a copy**. Keep accompanying journal files together with the source. Open the new copy and use your old local email and password. The device profile is separate. MongoDB data cannot be imported through this dialog.
- **Before upgrading**, close all windows after making a backup. Use the same Windows profile. Verify the active library, saved script and chat after the upgrade. Uninstall via Windows Settings. The installer is configured to keep user data. Make a backup first and test recovery on a disposable library before relying on it.

### Desktop and browser boundaries

Desktop opens a private loopback port selected by the operating system, separate from the CLI server on port 5000. It uses isolated window sessions, a sandboxed renderer and a small set of native file and library controls. The service exits with the app. The standalone desktop configuration uses SQLite and QuickJS. It does not load the developer's environment file or activate optional shell or model integrations. For a second computer, use [Share and Join team](TEAMS.md). Only the temporary team endpoint listens on a private network. Updates are manual.

## Build and test on Windows

Use Windows x64 with Node 22.20 or a compatible newer release and npm. The setup and first packaging command require network access to download build tools. Run from the repository root.

```powershell
npm run desktop:setup
npm run desktop
```

Close the development app before packaging. Use these commands to run the checks and create the installer.

```powershell
npm test
npm run e2e
npm run desktop:dist
npm run desktop:test
npm run desktop:test:payload
Get-FileHash .\release\Synvora-Setup-2.0.0-rc.1-x64.exe -Algorithm SHA256
```

For a quicker build without the installer, use `npm run desktop:pack`. The test launches `release/win-unpacked/Synvora.exe` with a new profile in the ignored `desktop/.test-data` directory. It exercises the real desktop executable, database and IPC. File picker responses and restart confirmation are simulated. The harness launches the second process itself. Keep the unpacked app together with its adjacent runtime and resources.

Run `npm run desktop:test:payload` after building the installer. It extracts the embedded app with the 7-Zip executable supplied by the Windows build tools, compares key files against the packaged build and runs the desktop suite from a temporary path with spaces. This leaves your Windows installation and regular profile alone.

To test older libraries, place each published installer in `release/` with its original filename and run the corresponding command.

| Starting version | Command |
| --- | --- |
| [v0.9.0-beta.1](https://github.com/AdityaJRDev/Synvora/releases/tag/v0.9.0-beta.1) | `npm run desktop:test:payload -- --upgrade` |
| [v1.0.0-rc.1](https://github.com/AdityaJRDev/Synvora/releases/tag/v1.0.0-rc.1) | `npm run desktop:test:payload -- --from-rc1` |
| [v1.0.0-rc.2](https://github.com/AdityaJRDev/Synvora/releases/tag/v1.0.0-rc.2) | `npm run desktop:test:payload -- --from-rc2` |
| v1.1.0-beta.1 | `npm run desktop:test:payload -- --from-v11` |
| v1.2.0-beta.1 | `npm run desktop:test:payload -- --from-v12` |
| v1.3.0-beta.1 | `npm run desktop:test:payload -- --from-v13` |
| v1.5.0-beta.2 | `npm run desktop:test:payload -- --from-v15` |
| v2.0.0-beta.1 | `npm run desktop:test:payload -- --from-v2-beta` |
| [v2.0.0-rc.1](https://github.com/AdityaJRDev/Synvora/releases/tag/v2.0.0-rc.1) | `npm run desktop:test:payload -- --from-v2-rc1` on a newer build |

The installer tests skip a baseline equal to the current version. The local payload command rejects that pairing. For repeatable keyboard, offline export and two-instance collaboration trials on one PC, see [2.0 validation](V2-VALIDATION.md#repeat-the-desktop-trials).

Use `npm run desktop:test:payload -- --from-v17` with the local v1.7 installer in `release/v1.7.0-beta.1/`. The smoke test imports exported sales data and reads the new table from Python.

To test an upgrade from the local v1.6 Beta 1 installer, place the verified build in `release/v1.6.0-beta.1/` and run `npm run desktop:test:payload -- --from-v16`. The test checks running SQL and saving a CSV from the upgraded app.

To test the local v1.4 beta build, use `npm run desktop:test:payload -- --from-v14` with the matching installer in `release/v1.4.0-beta.1/`. Set `SYNVORA_TEST_STAGED=1` if the new installer and win-unpacked folder are under `release/v2.0.0-rc.1/`. Use the same procedure with `--from-v18` and the verified local 1.8.0-beta.1 installer to rehearse database migration. Use `--from-v118` to test the local 1.18.0-beta.1 build upgrading to 2.0. These local artifacts are excluded from CI downloads.

Each test verifies the pinned checksum and uses a temporary profile for both extracted executables. It creates a project, message, checkpoint and backup in the older version, reopens them in the current app, interrupts the test renderer after a private draft reaches SQLite, recovers the draft as a separate project and imports the backup into a separate library. This does not run Windows setup.

On English Windows, run `./desktop/test/installer.ps1 -PreviewOnly` in PowerShell to check the folder chooser and dismiss it before installation. Full automated installation runs only on disposable GitHub-hosted Windows runners. The wizard job exercises a custom folder, **Finish**, Start menu and desktop launches, file comparisons and uninstall with library retention. It then downloads the pinned older installers, checks their SHA-256 values before execution and verifies a project and chat after each upgrade and reinstall. A separate job installs the current build as a temporary standard user, checks the installed app archive and both shortcuts, then verifies library retention after uninstall.

The upgrade checks create a named checkpoint and backup before installation. After reinstalling, they import the backup into a separate library and reopen it to check code, history and chat. The [RC2 field validation](STABLE-READINESS.md#rc2-field-validation-on-one-pc) also covers the published download under a temporary standard account.

**Release checks still required.** Verify Windows setup, Start menu discovery, upgrade and uninstall on a clean standard-user account. Review code signing and build-tool advisories before public distribution. The Windows CI job builds and exercises the app on public repositories. It does not publish artifacts. See the [release checklist](RELEASE.md).
