# Synvora 2.0 Release Candidate 1

RC1 keeps the [2.0 workspace and team review features](V2-BETA.md) and focuses on keeping work accessible during interruptions. It runs locally with the existing free tools. No new accounts, subscriptions or database migrations are required for a Beta 1 upgrade.

## Try the recovery flow

1. Open **Blank script**, type a line, return to **All workspaces** and accept the prompt to keep your unsaved edits in Drafts.
2. From **Drafts**, select the entry by project, file and timestamp. Choose **Save text copy** to keep the selected text on this device. The suggested filename ends in `.txt`. The desktop app asks for a new filename if a file already exists.
3. Inspect the copy. The draft stays available and the project remains unchanged. **Recover as new workspace** creates a separate project. To compare with the original instead, reopen it and choose **Recover → Open as private draft → Review changes**.
4. **Load theirs** and **Replace with mine** now ask for confirmation. Cancel if you need to compare first. See [draft storage and privacy](RECOVERY.md#recover-a-local-draft) for limits.

The text copy works in an already open session without contacting a server. Browser users still need the service to sign in after reloading. A copy contains one draft and excludes project history, dependencies and database records. Protect exported text on shared devices.

## Search and tools

While watching a teammate's unsaved typing, press **Ctrl+Shift+F** and open a result. The editor leaves Watch live and selects the text from your draft or the saved project. Selecting another result with the arrow keys reuses the same search while the project and query stay unchanged.

If the Git panel, Branch board, GitHub clone dialog or Sync Center fails to load, dismiss the warning and save your work. Check the local service and reload when ready. If you were performing a remote operation, verify the repository or database state before retrying.

## Windows upgrade

Save your work and use **Libraries → Save backup** in the old version. Keep a separate copy of Git history and important drafts. Close Synvora and follow the [Windows guide](DESKTOP.md). Keep the pre-upgrade backup for rollback. The installer is unsigned.

The package check compares the frontend build with the staged files, including panels loaded on demand. Startup checks the installation manifest with bounded file reads. A checksum helps detect mixed or incomplete installations. It does not identify the publisher.

To rehearse an upgrade locally, put the verified Beta 1 installer in `release/v2.0.0-beta.1/` and build RC1 with `npm run desktop:dist`. Run `npm run desktop:test:payload -- --from-v2-beta`. If the RC build is also in a versioned folder, set `$env:SYNVORA_TEST_STAGED = '1'` first. This uses a disposable profile and extracted apps, leaving the installed copy alone.

## Before Stable

See the [2.0 validation record](V2-VALIDATION.md) for results, reproduction commands and open checks. Keep the public RC1 tag pinned to the tested revision.

- Run all four verification jobs on the release commit. Check the setup wizard, a standard Windows account, upgrade from Beta 1, uninstall, reinstall, retained pins and backup restore.
- Confirm the exact published installer matches the reviewed checksum and run the published installer workflow.
- Test live collaboration on two computers over campus Wi-Fi and separate home networks. Include a dropped connection, simultaneous edits, draft recovery and access revocation.
- Exercise authenticated GitHub reviews in an approved disposable repository and external database synchronization with disposable test data. Record any outstanding failures before promotion.
