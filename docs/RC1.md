# Synvora 1.0.0-rc.1

This release candidate targets Windows x64 and the local browser app. It uses the existing SQLite store, QuickJS runner and private team connection. No subscription, paid signing service, remote database or new hosted service is required. Network collaboration still needs a permitted route between devices.

## Changes users can check

- **Faster dashboard.** Open the dashboard first, then a workspace. The browser fetches the editor, parser and collaboration code when you enter a project. Versioned assets are reusable across reloads. The application shell revalidates and API responses use no-store.
- **Connection recovery.** If the workspace opens but cannot load its initial state, use **Retry sync** after connectivity returns. If the local server cannot be reached during launch, use **Try again**. If a workspace component fails to load, reload the workspace or go back to the dashboard. Inspect Drafts after a failure.
- **Installation checks.** The Windows app compares the version and checksums of its service files and frontend assets with the build manifest before opening a library. Open **Libraries** for the count. Reinstall the same trusted release if the check fails. The manifest cannot establish who published the app.
- **Backup validation.** Incompatible workspace layouts are rejected during import. Keep the original backup, use the version that created it and export the project if needed.

## Performance evidence

| Local measure | 0.9 beta 1 | 1.0 RC1 |
| --- | ---: | ---: |
| JavaScript referenced by the initial HTML, uncompressed bytes | 855,349 | 232,228 |
| Modules loaded by a fresh Node process creating an in-memory SQLite hub | 892 | 210 |

The JavaScript total sums the module script and module preload files in the built HTML. It excludes fonts, CSS and deferred workspace downloads. The browser regression test checks the initial script requests against a 300,000-byte limit. The module counts reflect the local dependency tree. MongoDB models and certificate generation now load when selected. These measurements do not estimate startup time on another computer.

## Local verification

On Windows x64, 21 backend tests, 8 desktop unit tests and 20 browser tests passed. The root, backend and frontend npm audits reported no known vulnerabilities in this dependency snapshot.

The installer payload test compared the executable, application archive and manifest against the staged build. It verified 32 application files and ran the desktop suite from the extracted installer in a directory with spaces. The setup preview confirmed the folder chooser, Browse and Install buttons. It stopped before installation. The automated tests used disposable local profiles and loopback services.

## Verification before stable release

See the [stable readiness record](STABLE-READINESS.md) for follow-up evidence, repeatable checks and remaining field trials.

1. Run `npm test` and `npm run e2e`. Test the [Windows installer payload](DESKTOP.md#build-and-test-on-windows), including its isolated launch, backup and recovery.
2. On a clean standard Windows account, test the installer, Finish button, both shortcuts and a second launch. On a disposable profile with a previous version, back up a project and upgrade. Reopen the project, inspect chat and history, restore a backup as a separate library and check uninstall behavior.
3. Repeat the [team pilot](TEAMS.md#pilot-checklist) on separate computers on campus and across homes. Test a revoked guest and a reconnect with pending edits.
4. Run the [student pilot](FIRST-SITE.md#pilot-checklist) on lower-resource hardware. Record results, accessibility issues and any cost.
5. Review installation provenance, preview isolation, private network permissions and the [release checklist](RELEASE.md). Run optional MongoDB and Docker checks where those configurations are supported. Publish as a pre-release until the remaining checks are complete.
