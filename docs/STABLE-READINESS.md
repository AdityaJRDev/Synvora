# Synvora 1.0 stable readiness

**1.0.0 is under validation.** The published RC2 remains a pre-release. Follow the [upgrade guide](V1.md) and record the [remaining trials](#remaining-release-gates) on a private [field sheet](FIELD-TRIALS.md). Review all four jobs for the exact candidate commit. Both Windows jobs now build that revision. One exercises installation as a standard user and the other tests upgrades from the published beta, RC1 and RC2. Each runner builds its own installer. Verify the actual distribution files separately.

## RC2 field validation on one PC

The [published RC2 installer](https://github.com/AdityaJRDev/Synvora/releases/tag/v1.0.0-rc.2) for `eba0518` matched SHA-256 `b3769e189823658627f7436799b1434c4e88c55b6fde6ad3f92c6e9d1d5517df`. Windows reported `NotSigned`. The 25 December 2026 trials used synthetic projects, one PC, WSL2 and public Windows runners at ₹0.

| Trial | Evidence and limits |
| --- | --- |
| [Published download](https://github.com/AdityaJRDev/Synvora/actions/runs/51726405102) | Both jobs verified the release checksum before extraction. A temporary non-admin account with a restricted PATH completed the wizard, launched from Finish and both shortcuts, closed the app, uninstalled and retained the library. A separate runner upgraded from the beta and RC1, reinstalled, imported each older backup into a separate library and checked code, chat and a named checkpoint. Automation drove setup and simulated the file picker. The runners contain developer tools. |
| Two packaged apps | Independent services, profiles and SQLite libraries on loopback passed with 0 and 80 ms added round-trip latency. The trials exercised rejected and reused invitations, approval numbers, viewer restrictions, following a page change, a save ending the presentation, conflicts, typing, running, chat and simultaneous editing. After a connection drop the saved file contained both pending edits once, including after restarting the host. Removal prevented delivery of a later message. |
| First website | The packaged app completed keyboard editing and export with forced colors, reduced motion, 125% zoom and fourfold CPU throttling. The accessibility tree exposed names and roles for the walkthrough, Help, search and editor. The extracted ZIP opened directly in offline Chrome at 390 px with working filters. Relaunching the app retained the edit. This checks software behavior only. |
| Disconnected browser | In a temporary Linux namespace with only loopback, 23 of the 24 original cases passed. The manual preview test timed out before changing the setting. The dashboard could miss F1 on first paint. An immediate F1 trial reproduced this on 9 of 24 loads at fourfold CPU throttling. Registering the shortcut before paint passed all 24 attempts in the same trial. The published RC2 binary predates this correction. |

The [published installer workflow](../.github/workflows/published.yml) now runs manually after publication. Select the reviewed release tag and supply the SHA-256 of the independently tested local installer. The [download check](../desktop/test/published.ps1) requires the version in that checkout and verifies both the downloaded checksum and installer before extraction. The normal [verification workflow](../.github/workflows/verify.yml) builds from the checkout. Preserve these two separate results. Repeat the [remaining trials](#remaining-release-gates) against the exact proposed Stable files.

## RC1 evidence

One physical PC was available for the 24 December 2026 verification. The automated runs used synthetic accounts and projects. The remaining field checks require volunteers and existing equipment. Budget used for these checks was ₹0.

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

The [merged verification run](https://github.com/AdityaJRDev/Synvora/actions/runs/51603978284) passed on main at `aec0e27`. The crash test covers a persisted draft. It cannot establish survival of keystrokes before the draft write, disk failure or total power loss.

## Additional single-PC evidence before RC2

The suite at this stage had 22 backend, 9 desktop unit and 24 browser tests. Check all four [CI jobs](https://github.com/AdityaJRDev/Synvora/actions/workflows/verify.yml) for the exact commit being reviewed. The tests used the existing PC, WSL2 and standard public runners at ₹0.

| Trial | What the check establishes |
| --- | --- |
| Published Windows installer | [RC1 under a non-admin account](https://github.com/AdityaJRDev/Synvora/actions/runs/51606673766/job/159508421212) passed. The job checked the installer SHA-256, used a new profile with empty shell folders and restricted the child process search path to Windows directories. Silent per-user installation, Start menu and desktop shortcut launches, responsive windows, shutdown, uninstall and library retention passed. The runner has development tools installed. A separate CI job checks the wizard and upgrades using a rebuild. |
| Virtual private routes | Two Linux network namespaces used the normal private IPv4 adapter selection and team connection. Both the same subnet and separate subnets through a virtual router worked with approval, saves, chat, conflict detection and session closure. The routed trial added 40 ms in each direction. A blocked route produced an unreachable-host message. |
| Host pause | Pausing the host process until the connection timed out also disconnected the owner in the observed run. Guest writes were denied. A new invite and approval restored access to the earlier saved edit. The test checks the guest identity if the original session survives instead. |
| Keyboard and zoom | A 640×480 browser viewport with forced colors, reduced motion and fourfold CPU throttling completed registration, Help, the walkthrough, editing, save, preview, ZIP export and reopening the guide by keyboard. The test found an Escape issue in the published UI. The branch fix closes a populated Help search and returns focus. The packaged test checks the Help dialog at 200% zoom. |
| Refresh behavior | With fourfold CPU throttling, three spaced edits triggered three automatic preview loads. Manual mode triggered none while typing, then one after explicit reload. Both rendered the final event title. Editor JavaScript heap samples in test logs are point measurements and exclude other processes. |

Windows reported `NotSigned` for the checksum-matched public RC1 installer. The Help change is newer than that binary. Test the exact installer and source intended for distribution again before promotion.

## Repeat locally

Use the [desktop instructions](DESKTOP.md#build-and-test-on-windows) for setup and the installer upgrade tests. Run `npm test` followed by `npm run e2e` for the normal checks. The browser tests request free loopback ports and run with isolated in-memory databases.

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

### Isolated private routes on Linux

From the checkout root with backend dependencies installed, run `node backend/test-support/routes.cjs` inside Linux. This separate diagnostic needs Node 22.13 or later, unprivileged user and network namespaces, `unshare`, `nsenter`, `ip`, `tc`, `sysctl`, virtual Ethernet and the netem queue discipline. It ran under Ubuntu 24.04 in WSL2. Allow several minutes for the real heartbeat timeout and retry budget. It needs no external network, LAN listener or VPN account. The router and links exist only in child namespaces. If a system blocks these features, record the test as unavailable and leave its security settings intact.

The desktop and browser checks can be repeated with `npm run desktop:test:payload` after packaging, and `npm run e2e --prefix frontend -- access.spec.js` after building the frontend. The non-admin job runs on a disposable GitHub-hosted Windows machine only. It creates a random local account and removes it in a cleanup block.

## Remaining release gates

| Trial | Pass criteria |
| --- | --- |
| Campus Wi-Fi | Two physical computers on an approved peer-enabled network complete the [team pilot](TEAMS.md#pilot-checklist). Record any blocked route separately. |
| Different homes | Repeat the full pilot from separate homes over an approved private route at ₹0. Include a sleeping host, a reconnect with pending edits and a revoked invite. Never expose the local web port publicly. |
| Standard Windows user | Check the final build interactively on a clean non-admin machine without developer tools. Record actual setup prompts, Start search indexing, upgrade, uninstall, reinstall and backup recovery. Verify the signature status of the exact installer. |
| Student pilot | A first-time user completes the [first site pilot](FIRST-SITE.md#pilot-checklist) on lower-resource hardware. Check keyboard navigation, assistive technology, zoom, offline use after installation and the extracted ZIP outside Synvora. |
| Release review | Complete the [release playbook](RELEASE.md), review outstanding defects, record supported combinations and repeat verification on the actual release build. Keep the RC available for rollback. |

For each trial record date, commit or installer checksum, OS and device class, route category, elapsed time, cost, actual outcome and recovery steps. Record blocked and skipped trials explicitly. Stop promotion on lost edits, unauthorized access, unexplained installation failure or a required paid dependency.
