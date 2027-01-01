# Synvora 2.0 validation

The one-PC trials below used synthetic workspaces, Windows x64, Chrome, Node 22.20.0, Ubuntu 24.04 under WSL and public GitHub-hosted runners on 1 January 2027. Additional spending was ₹0.

## Tagged 2.0.0 build

The [v2.0.0 tag](https://github.com/AdityaJRDev/Synvora/tree/v2.0.0) resolves to `2214d703cdc38ec55f365619dba1662ddd53828a`. RC1 remains a separate pre-release. The tagged README still shows the RC1 heading. The four package versions, their lockfiles and the running desktop build all report 2.0.0.

The maintainer build used a clean local clone at the tagged commit and the extracted 254-file source ZIP. All 120 backend and desktop tests and 55 Chrome tests passed. Frontend lint passed. The unsigned installer passed clean startup and upgrade tests from Beta 1 and RC1 using extracted payloads. All 117 application files passed the installation check. All 92 manifest files outside node_modules matched their corresponding files in the build directory.

The keyboard and offline export trial passed. In the first zero-delay team trial, the test waited five seconds for the editor approval prompt and timed out. The same unmodified trial passed three consecutive reruns. The 80 ms round-trip case passed. The cause of the first timeout remains unconfirmed. A subsequent change to the test allows for the six-second connection timeout and checks for matching approval digits without logging them. Both delays passed with that change.

Two copies of the tagged build passed live community relay editing, cached Python package execution and shared SQL results. MySQL, PostgreSQL and anonymous GitHub review checks passed. Five Windows and Ubuntu collaboration scenarios passed. Isolated Linux tests verified a blocked route, host pause and reapproval after session expiry. These trials used one physical computer.

All four jobs passed on both [main](https://github.com/AdityaJRDev/Synvora/actions/runs/53151701806) and the [v2.0.0 tag](https://github.com/AdityaJRDev/Synvora/actions/runs/53164937578), including nine Windows upgrade baselines through RC1. These jobs build separate installers. Compare the intended download with its recorded SHA-256 and repeat the published installer workflow after uploading. The [offline checklist](FIELD-TRIALS.md#offline-checklist) helps testers record the remaining physical trials.

## Published release candidate

The [RC1 release](https://github.com/AdityaJRDev/Synvora/releases/tag/v2.0.0-rc.1) points to [be85e3f](https://github.com/AdityaJRDev/Synvora/commit/be85e3f2cb93fd01ca3397ae6a46bacdbab0d052). The Windows x64 installer is unsigned. The 147,183,138-byte download, GitHub digest, checksum file and locally reviewed installer agreed on SHA-256 `190f7464f530f93142b6a57d64243faced6fd2c46698a2bce546505947bfa872`. The extracted app verified 117 files. A checksum alone cannot identify the publisher.

| Check | Result and scope |
| --- | --- |
| Automated verification | The [main run](https://github.com/AdityaJRDev/Synvora/actions/runs/53087713769) and [RC1 tag run](https://github.com/AdityaJRDev/Synvora/actions/runs/53087714869) each passed local, optional-services, windows-desktop and windows-standard-user. Those jobs build from source. |
| [Hosted installer verification](https://github.com/AdityaJRDev/Synvora/actions/runs/53094073302) | Both jobs passed against the published download. The non-admin test covered setup, shortcut launches, uninstall and library retention. The upgrade job used eight pinned installers through 2.0 Beta 1. It verified code, chat and a checkpoint after upgrade, reinstall and restoring backups into separate libraries. The Beta 1 project also retained its pin. |
| Recovery | The extracted app recovered a persisted draft after a forced renderer crash. Export to a text file, overwrite protection, recovery into a new workspace, the unchanged original, restoring a library, a local Git commit and Python access to SQLite passed. Automated file dialogs supplied temporary paths. |
| First website | Keyboard editing, focus, Help, preview and ZIP export passed with forced colors, reduced motion, 125% zoom and fourfold CPU throttling. The exported ZIP contained only the expected site files. It worked offline at 390 px in Chrome, and reopening the app preserved the edit. |
| Two desktop instances | Separate services and libraries passed at 0 and 80 ms added round-trip delay. Tested decline, expiry, approval, viewer restrictions, following a saved site, conflicting saves, live typing, shared execution, chat, same-line edits and undo. During a forced disconnect both sides edited. Each change appeared once on both sides and persisted on the host after restart. The removed guest received no subsequent message. |
| Cross-OS sessions | All five Chrome team scenarios passed with a Windows service and a Linux guest service on WSL loopback. These include relay loss, offline merge, draft retention when retries run out, access revocation and reviewing a shared branch proposal. |
| Network routes | Isolated Linux namespaces passed same-subnet and separately routed trials with a blocked route, 80 ms added round trip and a paused host. A stale save conflicted and an expired session required a new invitation. The first run on the Windows-mounted directory timed out. The rerun used the Linux filesystem. |
| Live community relay | Three tests passed on the deployed relay. Five independent services received 100 edits in order. Other checks covered approval, revocation, interrupted connections and host sign-out. Two copies of the published Windows app also paired, synchronized simultaneous edits, installed a cached Python package, stopped and restarted Python, reviewed a generated file and shared SQL output. All clients used one physical internet connection. |
| External databases | Four trials passed across Chrome and desktop with temporary MySQL 8 and PostgreSQL 18 databases. Coverage included read restrictions, stale edits, two-way sync, reconnect, approved writes and rollback of an invalid PostgreSQL batch. MySQL background changes reached a teammate while the owner stayed on the dashboard. |
| Authenticated GitHub | The packaged pull request module used GitHub CLI with real branch references from a new private repository containing synthetic text. It opened a PR, verified the patch, rejected self-approval and a stale review, posted a comment at the expected revision, merged and verified the file on the default branch. This tested the backend directly. Private desktop clone, a second reviewer and protected branch rules were outside this trial. The CLI revoked its token and signed out. |

## Local 2.0.0 rehearsal

The rehearsal began with a Git archive of RC1 in an isolated folder. Only that copy used version 2.0.0 in the four package manifests and lockfiles. The test changes pin the published RC1 digest and check that pinned workspaces survive the upgrade. The root and frontend lockfiles update development dependencies for minimatch and its matcher, plus tar in the Windows build. All four npm audits reported zero findings after the updates. The audits cover known dependency advisories.

The Windows build and frontend lint passed. All 120 backend and desktop tests and all 55 Chrome tests passed. The extracted 2.0.0 installer passed the upgrade from the published RC1. The trial checked 117 files, retained work and pins, restored a backup, recovered a draft after a renderer crash and read the saved database from Python. The student and two team trials below passed on the same build. Two copies also completed the live community relay trial with Python and SQL. The local tests used temporary profiles and left the installed copy alone.

The RC1 tag job spent nearly 18 minutes on eight upgrade paths. Future Windows upgrade jobs have a 30-minute limit to allow for the ninth path from RC1. The revised hosted jobs need to run on the final commit.

## Repeat the desktop trials

Run from a matching Windows checkout with installed dependencies, Chrome and a trusted build. The script checks the manifest and app version and uses temporary profiles. The team delay is one-way in milliseconds. The local proxy interrupts the editor connection while leaving the system network settings unchanged.

```powershell
$app = 'release/win-unpacked/Synvora.exe'
node scripts/verify-desktop.cjs $app student
node scripts/verify-desktop.cjs $app team 0
node scripts/verify-desktop.cjs $app team 40
```

For a newer build, place the original RC1 installer under `release/v2.0.0-rc.1/` and run `npm run desktop:test:payload -- --from-v2-rc1`. This tests extracted files without replacing an installed application. Run the [Windows installer workflow](DESKTOP.md) on disposable machines for actual installation.

Other checks use `node --test backend/test/*.test.js desktop/test/*.test.cjs`, `npm run lint --prefix frontend` and `npm run e2e`. Set `SYNVORA_WSL_DISTRO` and `SYNVORA_WSL_NODE` in a separate Windows terminal and run `npm run e2e --prefix frontend -- team.spec.js` for the cross-OS trial. On a Linux filesystem, run `node backend/test-support/routes.cjs` with network namespaces available. For optional database checks, run `node scripts/verify-mysql.cjs` and `node scripts/verify-postgres.cjs` with the corresponding database tools installed. Repeat each with the path to the desktop executable as the final argument.

## Before publishing Stable

1. Record the two physical [field trials](FIELD-TRIALS.md) on permitted campus Wi-Fi and from separate homes. Check simultaneous edits, a dropped connection, host sleep, draft recovery and removal. One PC cannot establish how campus client isolation, home routers or actual sleep and wake behave.
2. Check Start search on a clean Windows computer without developer tools. Ask a first-time user to try the keyboard and export flow and record any help needed. Automated focus and accessibility checks cover only part of that experience.
3. Follow the [release playbook](RELEASE.md). Verify the exact source and installer checksums and all four jobs for both refs. Keep the RC1 release intact. After publication, run the published-installer workflow with the reviewed Stable checksum.
