# Synvora release playbook

[Project plan](ROADMAP.md) · [Contributor guide](../CONTRIBUTING.md) · [Security policy](../SECURITY.md)

Use this checklist for every public source release. An item stays open until its evidence exists. Record the commit, version, tester, machine, commands, result and any known limitation. A checklist in Git does not mean a release has been published.

## 1. Preserve the current project

- [ ] Inspect the working tree, including untracked source. A fresh clone must include the server modules, tests, lockfiles, workflow, license and guides. Match the versions in the root, backend, frontend and relay packages and lockfiles.
- [ ] Keep a private copy of the old installation. Stop the server before copying its full SQLite data directory, including associated files. If other storage is enabled, back it up separately. Test the restore on a separate installation. Never check these backups into Git.
- [ ] Record an anonymized test fixture from the old schema using generated accounts and sample projects. Do not copy a user's actual database into fixtures.
- [ ] Review the running version, pending changes and schema before an upgrade. A second successful start can point at an older running process. Verify the version on the responding server and show it in the UI before the first beta.

## 2. Prepare a reviewable candidate

- [ ] Freeze the feature list. Document breaking changes, minimum runtime, supported environments and what remains experimental. Align the root and package versions, lockfiles, migration identifiers, docs and release notes.
- [ ] Review all files and Git history intended for distribution. Exclude environment files, real user data, database and journal files, volume content, recordings, unredacted logs, dependency folders and local test output. Allow the sanitized environment example. Rotate any exposed credentials before publishing.
- [ ] Confirm contributor rights, copyright attribution, [ISC license](../LICENSE), font notices and generated third-party notices. Document any optional tools or models with separate terms. Never bundle model weights by default.
- [ ] Check project name, screenshots and examples for accidental personal or proprietary material. Use synthetic identities. Provide setup, uninstall, upgrade, backup, restore, rollback, issue reporting and private security reporting instructions.
- [ ] Build from the reviewed revision in an empty directory using locked dependencies. Keep distribution artifacts separate from private workspaces. Inspect the archive file list, record a checksum and test the actual extracted archive.

### Prepare local release files

From the clean, reviewed Git checkout, run `npm run release:source`. It checks common private paths in the committed tree and writes a versioned ZIP and SHA-256 file in `release/`. Review the contents separately for secrets and permissions. Extract the ZIP into a fresh folder and run the [Windows build and tests](DESKTOP.md#build-and-test-on-windows) there. Include each applicable [pinned upgrade baseline](../desktop/test/baselines.json).

Copy the tested installer back to the original checkout's `release/` folder and run `npm run release:check` there. It compares the ZIP against a new archive from HEAD and checks the source checksum. It records the installer's SHA-256 on the first run and compares it on later runs. Repeat on the same machine with the same Git settings. A conflict stops preparation. Preserve earlier artifacts separately before rebuilding. A digest alone cannot verify the publisher or prove that an installer was compiled from a specific commit.

After a reviewed release is published, run **Verify published Windows installer** manually in Actions on the release tag. Provide the independently verified local installer SHA-256, without the filename. Both download jobs compare the hosted installer and checksum file against that input. Keep this separate from the regular CI rebuild results.

### Verify a tagged bundle before uploading

Use the maintainer checkout with the local tag. Put the tested installer, source ZIP and their two original `.sha256` files in `release/v<version>/`. For 2.0.0 the names are `Synvora-Setup-2.0.0-x64.exe` and `Synvora-2.0.0-source.zip`. Keep earlier builds in separate folders.

```powershell
npm run release:verify
npm run release:verify -- --github
npm run release:field
```

The first command checks the tagged package and lock versions, scans tracked paths, regenerates the Git archive in memory and compares the local files with their checksums. Use the same Git settings and time zone as the original archive. The installer check detects changes relative to its checksum. Keep the digest from the independent payload tests for comparison.

The second also uses read-only public GitHub requests. It checks the tag revision and the most recent push runs for both `main` and the version tag at that commit. All four named jobs must succeed on both. Pending, failed, skipped or missing checks stop verification. This is a point-in-time check. Run it again after pending jobs finish.

The last command repeats the offline checks and creates a self-contained [field checklist](FIELD-TRIALS.md) next to the installer. It preserves existing files and stops on conflicting content. These tools neither publish files nor create tags. Keep the release verification report separate from personal trial notes.

## 3. Establish release evidence

Use the browser checks below and the [Windows packaging and payload checks](DESKTOP.md#build-and-test-on-windows). Follow the [2.0 validation record](V2-VALIDATION.md) with a private copy of the [trial sheet](FIELD-TRIALS.md).

```sh
npm run setup
npm test
npm run e2e
npm audit
npm audit --prefix backend
npm audit --prefix frontend
npm audit --prefix relay
```

See [browser prerequisites](../CONTRIBUTING.md). Run tests against disposable databases. Archive useful redacted results locally. A dependency audit does not establish application security.

| Evidence | Method | Required result |
| --- | --- | --- |
| First run | Fresh machine or clean profile, no environment file, no optional services | Install, start, create, run, stop and reopen from the guide. Repeat startup reports the right instance |
| Windows package | Standard user, no developer tools, clean install and upgrade, second launch, uninstall and reinstall | Verify identity and version, document signing status, preserve projects and stop all child processes |
| Real connections | Physical computers on permitted campus Wi-Fi and separate home networks. Repeat with a blocked route and a sleeping host | Both supported live routes pass without paid prerequisites. Failed connections preserve drafts and explain recovery |
| Web project | Build the campus events starter with two people, restore a checkpoint, export and serve the ZIP outside Synvora | The filter, assets and narrow layout work. Private workspace data is absent from the ZIP |
| User separation | Owner, collaborator and outsider in separate browser profiles, plus direct HTTP and socket tests | Only authorized actions succeed. Changing client identifiers cannot expose another workspace |
| Durability | Restart, interrupted write, session expiry, migration and restore drill | Acknowledged work is present. Unsent changes are recoverable or clearly identified. No partial project on failed import |
| Execution | Test each advertised runtime in its supported configuration | Expected output or bounded explanation, cancellation, cleanup and a successful next run |
| Interface | Small and large screens, keyboard only, visible focus, zoom, assistive technology | The core journey works without relying on color, dragging or a mouse |
| Optional services | Run MongoDB, Docker, Python and local model checks separately when offered | Publish exact tested combinations. Label or exclude unverified features. Core flow passes with all optional tools absent |
| Cost | Inspect startup calls and documentation. Repeat core tasks after installation without outbound internet | No required payment, commercial service account, third-party key, paid inference or external telemetry |
| Community | Ask a first-time contributor to reproduce a bug and run its test | Setup, issue template, test command and contribution route work without private help |

Before stable release, repeat mandatory checks for every advertised supported OS and browser. Track Windows, Linux and macOS separately. Never infer a second-device collaboration result from two browser windows on one computer.

## 4. Decide whether to release

- **Block release** for unauthorized data access, code running without the intended approval, data loss, corrupt migration, unrecoverable backup, exposed credentials, unexpected required billing or a broken primary install path.
- **Block a supported feature** if its acceptance test fails. Disable or remove it from the supported release, explain the change and rerun the affected journey. Never silently drop a promised core capability.
- **Allow documented minor issues** only with a clear workaround and a tracked follow-up. A release candidate remains a prerelease until the stable checks pass.
- Have the maintainer review the results. Seek an independent review of permissions, the execution boundary and recovery before a stable release. Keep this review community-based to stay within the budget.

## 5. Publish source and support users

- [ ] Review the public visibility decision and the exact commit. Keep publication separate from any deployment. Configure contributor guidance, bug and feature templates, security contacts and a visible support policy.
- [ ] Tag the reviewed revision. Use a prerelease tag for alpha, beta or release candidates. Include the tested artifact, checksum, getting-started steps, short captioned demonstration, cost assumptions, upgrade and rollback guide, known limits and feedback link.
- [ ] Verify the downloaded release from a clean account. Have a new user complete the first-run journey using only public materials.
- [ ] Triage reports after launch. Prioritize access, data loss and setup failures. Never request credentials, private source or full user databases in public issues.
- [ ] If a serious issue escapes, stop recommending the affected version, notify users, protect existing data, give recovery instructions and publish a corrected version with a regression test. Do not silently replace published archives.

## 6. Recover safely

1. Stop new writes. Preserve the failing installation and a separate copy of its data for diagnosis.
2. Restore the last known-good program and its matching pre-upgrade database in an isolated location. Do not run older code against a newer schema.
3. Compare project counts, saved contents, permissions and history with the known-good fixture or backup. Smoke-test sign-in, save, run and export.
4. Identify work newer than the backup. Offer a separate recovery or reconciliation path before switching users back. Communicate any known gap.
5. Add a regression test and repeat the upgrade drill before shipping the fix.

## Keeping releases at ₹0

Use local builds and standard local tests as the baseline. The current [workflow](../.github/workflows/verify.yml) skips private repositories. When using a public repository, check [GitHub's billing terms](https://docs.github.com/en/billing/concepts/product-billing/github-actions) before changing runner type, storage or automation. Avoid paid runners, metered integrations and services that automatically convert a trial to a subscription. Distribution must still work from a source archive without CI.
