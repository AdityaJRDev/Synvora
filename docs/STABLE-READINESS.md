# Synvora 1.0 stable readiness

**Decision for RC1 — keep the pre-release label.** One physical PC was available for the 24 December 2026 verification. The automated runs used synthetic accounts and projects. The remaining field checks require volunteers and existing equipment. Budget used for these checks was ₹0.

## Evidence

The [published candidate](https://github.com/AdityaJRDev/Synvora/releases/tag/v1.0.0-rc.1) is commit `7034218`. The local Windows x64 installer matched the published SHA-256 `5d6474f126438add3ce87758a78d7639df3526a6bccc9f707e94271fd45f1909`. The [previous beta](https://github.com/AdityaJRDev/Synvora/releases/tag/v0.9.0-beta.1) matched `0729e63218fe2100020f211172f18a37776edad404ccb545283e51557a69c410`.

The [original CI run](https://github.com/AdityaJRDev/Synvora/actions/runs/51513884972) failed the hidden shortcut launch, stalled preview and retry URL checks. The [first verification run](https://github.com/AdityaJRDev/Synvora/actions/runs/51515187099) passed after launching shortcuts visibly, using the desktop app's site isolation setting in Chromium and waiting for the failed workspace before recording its URL. These changes affect the test harness. A rebuild on CI has its own installer bytes.

| Check | Observed result |
| --- | --- |
| Windows x64 wizard and packaged app | Local wizard showed the install folder, Browse and Install. The extracted payload matched the staged executable, archive and manifest. Startup verified 32 files. |
| Hosted Windows setup | Custom folder, Finish, Start menu shortcut, desktop shortcut and uninstall passed on a disposable runner. Both shortcuts disappeared and the default library hash stayed unchanged. |
| Profile upgrade and recovery | The extracted beta created a project, chat, named checkpoint and backup. RC1 opened the same profile. A forced renderer crash after the draft reached SQLite was followed by recovery into a separate workspace. Original contents survived. Importing the beta backup opened a separate library with saved content, history and chat. |
| Browser and services | Windows passed 21 backend tests, 8 desktop unit tests, lint, a production build and 21 Chrome cases. Ubuntu under WSL2 passed the original 20 browser cases. The hosted Linux checks passed, including the optional MongoDB 8 and Docker job. |
| Cross-OS team | Windows hosted a project and Ubuntu under WSL2 joined through mirrored loopback. Two Chrome contexts on the same PC exercised pairing, preview, presentation, typing, execution, chat, concurrent changes and undo/redo. A second test interrupted only the test connection, edited the same line on both sides, observed convergence and persistence after reload, and removed the guest before a further message. |

All three jobs passed on [verification commit ccf3cf1](https://github.com/AdityaJRDev/Synvora/actions/runs/51516317051). A disposable Windows runner installed the published beta, created a project and chat, upgraded in place, uninstalled and reinstalled the current build. The project and chat reopened at both checkpoints.

### Follow-up checks

- **Full team.** Five local services paired one host and four editors. The host declined an additional invite at capacity. All five received the same 100 ordered updates, agreed on the file contents after each concurrent batch and ended the session without losing the saved project.
- **Extended outage.** The Windows and WSL team test declined an invite and rejected its reuse. A fresh editor joined and lost connectivity while typing. Once the actual retry budget ran out, the guest kept a local draft, reloaded and recovered a separate project. No unsent change reached the host.
- **Interrupted writer.** A child process made 50 committed edits and stored a message, then began a transaction that would clear them. Terminating the child before commit left the last committed code and chat in both the original library and its backup. The test copies the library before reopening it for writes.
- **Standalone website.** A student walkthrough exported just the HTML, CSS and JavaScript files. The local trial shut down Synvora and served the extracted content on a separate loopback port. The renamed event, filters and 390-pixel layout worked with outside page requests blocked. The regression test uses a separate browser context restricted to the static server for page requests.

The expanded suite includes 22 backend, 9 desktop unit and 22 browser tests. Require all three jobs to pass on the exact commit under review. See the [latest branch run](https://github.com/AdityaJRDev/Synvora/actions/workflows/verify.yml?query=branch%3Acodex%2Fstable-verification). The crash test covers a persisted draft. It cannot establish survival of keystrokes before the draft write, disk failure or total power loss.

## Repeat locally

Use the [desktop instructions](DESKTOP.md#build-and-test-on-windows) for setup and the two-installer test. Run `npm test` followed by `npm run e2e` for the normal checks. The browser tests request free loopback ports and run with isolated in-memory databases.

The optional PowerShell test below needs an existing WSL2 distribution with mirrored localhost connectivity, access to this checkout, Node 22.13 or later on Linux, and Chrome on Windows. Build first. Substitute the distribution name reported by `wsl.exe --list --quiet`. If Node is installed through a Linux version manager, set `SYNVORA_WSL_NODE` to the full Linux executable path for this shell.

```powershell
$env:SYNVORA_WSL_DISTRO = 'Ubuntu-24.04'
try {
    npm run e2e --prefix frontend -- team.spec.js
} finally {
    Remove-Item Env:SYNVORA_WSL_DISTRO
}
```

Use the ordinary local team suite if this route is unavailable. Record which route ran. Keep private test data, invites, addresses, logs and backup files out of public reports.

## Remaining release gates

| Trial | Pass criteria |
| --- | --- |
| Campus Wi-Fi | Two physical computers on an approved peer-enabled network complete the [team pilot](TEAMS.md#pilot-checklist). Record any blocked route separately. |
| Different homes | Repeat the full pilot from separate homes over an approved private route at ₹0. Include a sleeping host, a reconnect with pending edits and a revoked invite. Never expose the local web port publicly. |
| Standard Windows user | On a clean non-admin machine without developer tools, verify installer prompts, Start search, upgrade, uninstall, reinstall and backup recovery. Verify the final signed or unsigned distribution status explicitly. |
| Student pilot | A first-time user completes the [first site pilot](FIRST-SITE.md#pilot-checklist) on lower-resource hardware. Check keyboard navigation, assistive technology, zoom, offline use after installation and the extracted ZIP outside Synvora. |
| Release review | Complete the [release playbook](RELEASE.md), review outstanding defects, record supported combinations and repeat verification on the actual release build. Keep the RC available for rollback. |

For each trial record date, commit or installer checksum, OS and device class, route category, elapsed time, cost, actual outcome and recovery steps. Record blocked and skipped trials explicitly. Stop promotion on lost edits, unauthorized access, unexplained installation failure or a required paid dependency.
