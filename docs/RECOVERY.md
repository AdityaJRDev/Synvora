# Version history and draft recovery

Synvora 0.7 keeps project versions on the host and recovery drafts on the computer where you typed. Both use existing storage and need no paid service. Before upgrading, save your tabs and use **Libraries → Save backup** in the old desktop version. The first launch adds a history column to the local library. Older versions cannot be reconstructed retroactively.

## Save a checkpoint

1. Wait for **Synced** in Co-edit or save each manual tab.
2. The owner opens **History**. Other editors choose **Checkpoint**. Enter a short name such as “Working signup form” and click **Save checkpoint**.
3. Continue working. A checkpoint captures the saved project tree, including the archive. It excludes unsent drafts, chat, account settings, layout and console output.

The owner can inspect, compare, restore and delete named checkpoints. Editors can create checkpoints without gaining access to earlier or archived source. Viewers cannot create or manage checkpoints.

![Compare the current saved file against an earlier checkpoint](history.png)

## Compare, restore or undo

1. Open **History**, select a named checkpoint or automatic version and use the file dropdown to review changes. The left pane shows the current save. The right pane shows the proposed version. Highlighting spans from the first to the last changed line and can include unchanged lines between them.
2. Save private drafts and ask everyone to leave Co-edit. If the project changes during review, select the version again. A teammate who is offline may still have unsent edits.
3. Choose **Restore version** and confirm. The entire project returns to the selected contents, including file names, folders and archived items. Files created since the selected save disappear from the active project. A **Before version restore** safety copy is saved in the same database write.
4. Review the new files before choosing **Load changes** in Preview. The restore keeps chat, membership and settings intact. Other open windows receive the new saved state. Their unsaved drafts stay separate.
5. To undo, open **History**, select the latest **Before version restore**, check the comparison and restore it. This creates another safety copy.

Each restore advances revision numbers and resets the affected co-editing history. Older pending edits cannot silently overwrite the restored text. If a returning writer sees an unavailable-history message, use **Keep as draft**, then save a separate copy for comparison.

## Recover a local draft

Synvora checks unsaved manual tabs and unsynced Co-edit text about every 350 milliseconds and on normal page exit. Recovery is best effort. Sudden shutdown, disk exhaustion, clearing browser data or a crash between writes can still lose recent typing. Save or export important work. If you see a storage warning, export before leaving.

- **After reopening a workspace**, select **Recover**, preview the text and choose **Open as private draft**. It will not be uploaded automatically. Use **Save a copy** to preserve both versions. Replace the current save only after review. If the original file is gone, save a copy under a new path.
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
