# Synvora 2.0 Beta 1

This beta connects everyday project navigation, code search and team review. All three work with a local Synvora installation. Only GitHub operations and remote collaboration need a network.

## Return to a workspace

![Synvora Home with Campus events pinned above two recently opened examples](workspaces-v2.png)

Choose a row under **All workspaces** to reopen the original. **Examples** always creates an independent copy. The search field matches words in a workspace name in any order. Use **Shared with me** to find projects that another local account shared with you. A remote guest joins through **Join team** with an invite.

- **Pin** keeps a workspace above the rest, including when sorting by name. **Pinned** shows only pinned, active projects.
- **Archive** hides a project from your active list. Choose **Archived** and select the restore icon to return it. An existing pin is preserved. Archiving does not delete files or history, revoke a membership, stop database sync or prevent opening a direct workspace link.
- **Last opened** reflects the most recent connection from your profile, including reconnects. Older projects start with no recorded visit. Refresh the list for changes from another window.

These choices are part of your profile in the host library. Everyone using **Continue on this device** shares that one profile. Create separate local accounts to keep personal lists independent. The browser does not need local storage for pins.

## Move through a project

Use **Quick open** in the workspace header. It also works with these shortcuts when your browser lets the page handle them.

| Shortcut | Action |
| --- | --- |
| Ctrl+K | Find commands and files |
| Ctrl+Shift+O | Find a file by path |
| Ctrl+Shift+F | Search code across the project |
| Up / Down, Enter | Select and open a result |
| Escape | Dismiss Quick open |
| F1 | Search offline help and change settings |

The palette lists available tools for your role. For example, an owner can type “pull requests” to jump directly to that Git tab. Editors can open the team board. Database access follows the project's permissions. A menu command that opens a tool does not authorize a remote write.

Try **Campus events**, press Ctrl+Shift+F, type “Robotics lab” and press Enter. The editor selects the first occurrence on that result line. Local drafts take precedence over saved text and are labeled **Draft**. Code search matches literal text without case sensitivity and shows the first 100 matching lines. It excludes archived files, unsaved peer streams, unacknowledged co-edits, database records, Git history and files outside the editor. Wait for Co-edit to sync before switching files.

Choose **Focus editor** from Quick open to hide the file tree, chat and output without leaving the workspace. Use **Exit focus** to return. Running a script from the editor restores the output panel. Focus mode is available in Editor view with preview closed.

## Review together

1. As owner, open a linked GitHub repository and use **Quick open → GitHub pull requests**. Load requests and inspect one complete patch.
2. Read the patch including deleted lines. Confirm **Share patch with team** only if every current and joining editor, including guests, may read that text. Starting a new board replaces the old one.
3. An editor opens **Branch board** and leaves feedback. The owner sees those notes with the selected patch. Team notes and approvals are temporary. They do not submit a GitHub review.
4. When a request changes, reload the pull request and verify the new patch. For a private repository or a GitHub write, use the personal desktop session with GitHub CLI. See [Git and team review](GIT.md#review-a-github-patch-with-workspace-editors).

For an offline project, use **Git → Branches → Compare → Branch differences** instead. The owner can share one file and approve a proposal to create a local branch without switching the team's active branch.

## Upgrade and recovery

Before upgrading, save work, stop sharing, back up the library with **Libraries → Save backup** and keep Git history separately. Keep the pre-upgrade backup for rollback. Opening a library with v2 adds a table for personal workspace settings. An older build may reject a backup made with v2. A project export does not contain personal workspace settings.

Use matching versions across participating devices. See [desktop installation](DESKTOP.md), [recovery](RECOVERY.md) and [network options](TEAMS.md).

## Before a stable release

Verify the beta on fresh and upgraded Windows systems, including a standard user and the uninstall flow. Check collaboration across separate campus and home networks. For authenticated GitHub tests, use a disposable repository with approved test accounts and review its workflow limits first. Keep backup and restore results for the exact release candidate. Track unresolved regressions before promoting the build.
