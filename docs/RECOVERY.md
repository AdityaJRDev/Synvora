# Version history and draft recovery

Synvora keeps project versions on the host and recovery drafts on the computer where you typed. Both use existing storage and need no paid service. Before upgrading, save your tabs and use **Libraries → Save backup** in the old desktop version.

## Review offline edits

Use matching versions on the clients and host. Keep the editor tab open during a brief outage. On reconnect, Co-edit requests the missing edits first. If two people replaced the same text, one change may have already reached the host. The returning editor with an overlapping change leaves Co-edit and gets a private draft.

1. Compare **Your draft** with **Shared**. The highlighted span runs from the first to the last difference, which may include unchanged text. The shared pane shows the revision being reviewed.
2. **Merged result** starts with the shared file. Edit it to include the changes you want. **Start from draft** or **Start from shared** resets the whole result. Check the full file for unrelated changes before saving.
3. **Save merge** publishes the result for everyone. If another save arrives first, select **Review latest** and account for the new changes. The review keeps any custom result while updating the shared pane. Select **Co-edit** again when ready.
4. To postpone the decision, choose **Keep original draft**. The original local text remains available through **Review changes** or **Save a copy**. The temporary merge text is separate from the recovery draft. Copy it before closing if you need to retain it.

You can also choose **Review changes** for a recovered or out-of-date draft while its file still exists. Missing edit history requires manual review. Separate changes, adjacent replacements and simultaneous insertions at the same position still use CodeMirror's automatic merge. Synvora checks text ranges, so always inspect the result for logic errors.

## Save a checkpoint

1. Wait for **Synced** in Co-edit or save each manual tab.
2. The owner opens **History**. Other editors choose **Checkpoint**. Enter a short name such as “Working signup form” and click **Save checkpoint**.
3. Continue working. A checkpoint captures saved files, the archive and the [project database](PROJECTS.md#project-database). It excludes unsent drafts, chat, account settings, layout and console output.

The owner can inspect, compare, restore and delete named checkpoints. Editors can create checkpoints without gaining access to earlier or archived source. Viewers cannot create or manage checkpoints.

![Compare the current saved file against an earlier checkpoint](history.png)

## Compare, restore or undo

1. Open **History**, select a named checkpoint or automatic version and use the file dropdown to review changes. The left pane shows the current save. The right pane shows the proposed version. Highlighting spans from the first to the last changed line and can include unchanged lines between them.
2. Save private drafts and ask everyone to leave Co-edit. If the project changes during review, select the version again. A teammate who is offline may still have unsent edits.
3. Choose **Restore version** and confirm. The entire project returns to the selected contents, including file names, folders, archived items and the database. The comparison flags a changed database and displays its size. Restoring a project or database preserves the current access policy. Restoring a version from before a database was created removes that database from the current project. Files created since the selected save disappear from the active project. A **Before version restore** safety copy is saved in the same database write.
4. To keep newer code, choose **Restore database only** instead of restoring the entire version. It is available for snapshots with saved data. Reopen Database to inspect restored tables. Review the new files before choosing **Load changes** in Preview. The restore keeps chat, membership and settings intact. Other open windows receive the new saved state. Their unsaved drafts stay separate.
5. To undo, open **History**, select the latest **Before version restore**, check the comparison and restore it. This creates another safety copy.

Each restore advances revision numbers and resets the affected co-editing history. Older pending edits cannot silently overwrite the restored text. If a returning writer sees an unavailable-history message, use **Keep as draft**, then save a separate copy for comparison.

## Recover a local draft

Synvora checks unsaved manual tabs and unsynced Co-edit text about every 350 milliseconds and on normal page exit. Recovery is best effort. Sudden shutdown, disk exhaustion, clearing browser data or a crash between writes can still lose recent typing. Save or export important work. If you see a storage warning, export before leaving.

- **To save just the text**, open **Drafts** on Home or **Recover** in the workspace, select the right file and choose **Save text copy**. The app writes UTF-8 text with a `.txt` suffix and leaves the draft and shared file alone. This works offline in an already loaded session. Choose a new file on desktop. In a browser, check your downloads. Keep this unencrypted copy private.
- **After reopening a workspace**, select **Recover**, preview the text and choose **Open as private draft**. It will not be uploaded automatically. Use **Save a copy** to preserve both versions. Replace the current save only after review. If the original file is gone, save a copy under a new path.
- **When a file changed**, use **Review changes** to compare. **Load theirs** discards the current unsaved edits, and **Replace with mine** writes the draft to the shared file. Both ask for confirmation. Cancel to keep comparing.
- **If the host is unavailable**, open your own Synvora dashboard using the same local account. Select **Drafts**, inspect an entry and choose **Recover as new workspace**. This creates a separate single-file workspace on this computer using the original filename. The host never receives this copy. The normal project size and filename limits apply.
- **If you still have the original tab**, a short interruption can reconcile automatically. If the app has restarted, recovered text is a separate draft. Compare before combining because the host may already have received part of it.
- **To remove a recovery copy**, use **Drafts → Delete draft**. Recovered originals stay available until you remove them. Normal saves, successful sync and explicit tab discard clear the active tab's temporary copy. Avoid deleting recovery copies for windows still editing.

The Windows app uses a separate Drafts.sqlite file in the app profile, scoped to the selected library and local account. The browser uses local storage in the same browser profile and origin. Reopen the same hostname and port. Private browsing and site-data cleanup can remove drafts. Browser recovery still requires running your local Synvora service and signing in. Use a separate operating system or browser profile on a shared computer.

## Retention and privacy

- Automatic versions capture the saved state before manual changes. Co-edit batches share a snapshot for up to a minute per workspace. Automatic versions and safety copies share a rolling limit of 20 entries or 5 MiB of encoded snapshot data, whichever comes first.
- Up to 10 named checkpoints can use a separate 5 MiB per workspace. When full, the owner must delete an older named checkpoint to create another. Automatic saves never silently evict them.
- **Delete permanently** on an archived item removes every historical version containing the purged item, including named checkpoints and safety copies. This does not erase exported copies, past library backups or drafts on other computers.
- Full desktop library backups include retained history. Source ZIPs and project exports only include active saved files. Device drafts stay outside library backups.
- Versions are compressed and drafts are stored locally without encryption. Keep secrets out of projects and drafts. Protect local files and backups.
