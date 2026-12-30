# Git and GitHub in Synvora

Use **Git** in a workspace you own to record changes locally. Use **Clone from GitHub** on the dashboard to open an existing repository in a new workspace. Neither workflow requires a subscription or a Synvora cloud account.

## Set up the host

Install [Git](https://git-scm.com/downloads) on the computer that hosts the workspace. For Windows, include [Git Credential Manager](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/configuration.md) if you want private GitHub access or push. Restart Synvora after installation. The Windows package does not bundle Git. The browser app runs Git on its backend host. Remote teammates do not need Git to edit shared files.

| Operation | Workspace owner in browser or desktop | Continue on this device on Windows |
| --- | --- | --- |
| Local commits, diffs and branches | Yes | Yes |
| Clone and fetch public GitHub repositories | Yes | Yes |
| Private GitHub clone and fetch | No | With Git Credential Manager |
| Push a branch to GitHub | No | With confirmation and write access |

Members and guests may edit according to their workspace roles. Only the owner controls the repository. Every participant sees the active workspace files.

## Try a local branch

1. Open a workspace, save your edits and choose **Git → Initialize Git**. This creates an empty local repository on `main`.
2. Click a file to compare its saved text with the last commit. Green lines show additions and red lines show removals. The two number columns refer to the old and new files. A renamed path appears as a deletion plus an addition. Preview stops after 2,500 patch lines.
3. Select the files to commit. Expand **Commit as** to set the author name and email. Synvora defaults to a generic author. Check for secrets in every selected file. Enter a message and choose **Commit selected**. The whole selected file goes into the commit. Unselected changes remain in the workspace.
4. Open **Branches**, enter `feature/greeting` and choose **Create and switch**. Edit a file, save it and commit the change. **Commits** lists the latest 15 commits on the active branch.
5. Return to **Branches** and switch to `main` to see the original code. Choose **Merge** next to `feature/greeting` to fast-forward main. Once merged, you can delete the local feature branch. This does not delete a GitHub branch.

Before switching or merging, save all drafts, commit active file changes, close other workspace sessions and leave Co-edit. Branch changes apply to the whole workspace. Synvora takes a safety copy in History and preserves database contents, permissions and the archive. Each branch contains files, so empty folders may disappear when switching. Restoring a Synvora checkpoint changes the workspace without moving Git history. Review the resulting differences before committing.

## Work with GitHub

1. Choose **Clone from GitHub** on the dashboard. Try `octocat/Spoon-Knife` for a small public example. Enter an optional name, then choose **Clone repository**. Use only a repository you trust.
2. For a local project, create an empty repository on GitHub, then choose **Git → GitHub → Link GitHub repository**. Verify the address first. This beta supports one fixed destination per workspace. Linking sends no files. Clone repositories with existing content into a new workspace instead.
3. For a private repository or push, sign in through **Continue on this device** in the desktop app. Select **Use Git Credential Manager** for the operation. Complete the GitHub browser sign-in if prompted. Do not put an access token or password in the URL, source files or commit messages.
4. Choose **Fetch** to update the list of remote branches. Ahead and behind counts compare the current local branch against its last fetched counterpart. Under **Branches**, switch to a remote-only branch to create a local copy.
5. **Pull fetched** advances the active branch to the previously fetched commit if it is a clean fast-forward. To publish, review committed history, destination and permissions. Choose **Push branch** and confirm the branch and commit. A push can trigger GitHub workflows. Check your own GitHub workflow billing and limits before publishing.
6. If histories diverge, create a new local branch for your changes, push that branch and use a GitHub pull request. Synvora does not force-push or resolve divergent histories automatically. If a push times out, fetch and check the remote before trying again.

## Files, storage and limits

- The editor supports up to 100 files and folders including archived entries, 512 KB of total saved text and 64,000 characters per file. See [project files](PROJECTS.md). A branch needs at least one supported UTF-8 file. Choose small repositories with at most 5,000 tracked entries. Fetch monitors packed history against a 128 MiB threshold.
- Supported source files are imported from Git objects. Hidden paths, unsupported formats, symlinks, submodules and binary assets stay outside the editor. Such entries remain part of the Git history, including on push. No submodule checkout or Git LFS download is performed.
- Commits include explicitly selected saved files and deletions. Git ignore rules and file filters do not run in this workflow. Review any new files manually. Drafts, archived contents, project databases, database logins and chat are excluded. Archiving a tracked file proposes its deletion. Purging a file in Synvora does not erase older Git commits.
- Owner actions use the Git executable directly. Only GitHub HTTPS destinations are accepted. SSH URLs, local clone paths, arbitrary server URLs and embedded credentials are unsupported.
- A private bare repository for each workspace lives beside the host library under `<library>.synvora-git/<workspace-id>`. Keep this folder private. Synvora project exports and library backup files contain no Git objects. With the app stopped, back up the matching Git directory separately or push reviewed commits to a repository you control. An imported library copy starts without linked Git history.
- If the project changes during review, use **Refresh Git** before selecting files again. A busy error means another Git action is running. For a failed branch operation, compare **Changes** and **History** before continuing.

## Verification

`npm test` exercises real Git commits and local repository transfers with disposable data. `npm run e2e` tests the editor controls. The separate, optional online check `node scripts/verify-github.cjs` reads the public GitHub example in a temporary browser profile. Pass the path to an unpacked Synvora executable to run it in the desktop app. It never signs in or pushes.
